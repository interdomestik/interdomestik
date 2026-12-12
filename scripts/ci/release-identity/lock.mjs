import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fail } from './errors.mjs';

const BUSY_EXIT = 75;
const HELPERS = Object.freeze({
  darwin: ['/usr/bin/lockf', ['-s', '-t', '0', '3']],
  linux: ['/usr/bin/flock', ['-n', '-E', String(BUSY_EXIT), '3']],
});
// Process-lifetime references. There is deliberately no release function and no unlock: the kernel
// drops the lock when this process dies, and on nothing else.
const held = [];

function closeQuietly(fd) {
  try {
    fs.closeSync(fd);
  } catch {
    // already closed
  }
}

// The lock is taken on the open file description this process keeps. A short-lived helper
// (lockf on macOS, flock on Linux) locks that same description as its inherited fd 3 and exits;
// the lock then lives exactly as long as this process's descriptor. No other child ever receives
// the descriptor (Node opens it close-on-exec), so a surviving child cannot extend the lock.
// The lock file is created by the store initializer and its inode is never unlinked or replaced.
export async function acquireDoorLock(lockPath, { helper } = {}) {
  const [binary, args] = helper ?? HELPERS[process.platform] ?? fail('DOOR_LOCK_UNSUPPORTED');
  let fd;
  try {
    fd = fs.openSync(lockPath, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1)
      fail('DOOR_LOCK_ERROR');
  } catch {
    if (fd !== undefined) closeQuietly(fd);
    fail('DOOR_LOCK_ERROR');
  }
  const sameInode = () => {
    const open = fs.fstatSync(fd);
    const path = fs.lstatSync(lockPath);
    return open.nlink === 1 && open.ino === path.ino && open.dev === path.dev;
  };
  return new Promise((resolve, reject) => {
    const refuse = code => {
      closeQuietly(fd);
      reject(new Error(code));
    };
    let child;
    try {
      child = spawn(binary, args, { stdio: ['ignore', 'ignore', 'ignore', fd] });
    } catch {
      return refuse('DOOR_LOCK_ERROR');
    }
    child.once('error', () => refuse('DOOR_LOCK_ERROR'));
    child.once('exit', (code, signal) => {
      if (signal !== null || (code !== 0 && code !== BUSY_EXIT)) return refuse('DOOR_LOCK_ERROR');
      if (code === BUSY_EXIT) return refuse('DOOR_BUSY');
      try {
        if (!sameInode()) return refuse('DOOR_LOCK_REPLACED');
      } catch {
        return refuse('DOOR_LOCK_REPLACED');
      }
      const lock = {
        assertAlive() {
          try {
            if (!sameInode()) fail('DOOR_LOCK_LOST');
          } catch {
            fail('DOOR_LOCK_LOST');
          }
        },
      };
      held.push({ fd, lock });
      return resolve(lock);
    });
  });
}
