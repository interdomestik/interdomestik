import assert from 'node:assert/strict';
import { existsSync, linkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import * as lockModule from './release-identity/lock.mjs';
import { world } from './release-identity-test-support.mjs';

const { acquireDoorLock } = lockModule;
const refuses = (promise, code) => assert.rejects(promise, error => error.message === code, code);

test('the lock module offers acquisition only: no unlock, release, close or timeout', async t => {
  assert.deepEqual(Object.keys(lockModule), ['acquireDoorLock']);
  const w = world(t);
  const lock = await acquireDoorLock(w.store.lock);
  assert.deepEqual(Object.keys(lock), ['assertAlive']);
  lock.assertAlive();
});

test('a second descriptor on a held lock file is DOOR_BUSY, never a shared hold', async t => {
  const w = world(t);
  await acquireDoorLock(w.store.lock);
  await refuses(acquireDoorLock(w.store.lock), 'DOOR_BUSY');
});

test('helper failures are lock errors that fail closed, and only exit 75 means busy', async t => {
  const w = world(t);
  const sh = code => ({ helper: ['/bin/sh', ['-c', code]] });
  await refuses(acquireDoorLock(w.store.lock, sh('exit 1')), 'DOOR_LOCK_ERROR');
  await refuses(acquireDoorLock(w.store.lock, sh('exit 64')), 'DOOR_LOCK_ERROR');
  await refuses(acquireDoorLock(w.store.lock, sh('kill -9 $$')), 'DOOR_LOCK_ERROR');
  await refuses(
    acquireDoorLock(w.store.lock, { helper: [join(w.root, 'no-such-helper'), []] }),
    'DOOR_LOCK_ERROR'
  );
  await refuses(acquireDoorLock(w.store.lock, sh('exit 75')), 'DOOR_BUSY');
  // After every refusal the descriptor was closed: the real lock is still free to take.
  await acquireDoorLock(w.store.lock);
});

test('the lock file is never created or accepted in a non-standard form', async t => {
  const w = world(t);
  const missing = join(w.root, 'missing-lock');
  await refuses(acquireDoorLock(missing), 'DOOR_LOCK_ERROR');
  assert.equal(existsSync(missing), false);
  const link = join(w.root, 'lock-symlink');
  symlinkSync(w.store.lock, link);
  await refuses(acquireDoorLock(link), 'DOOR_LOCK_ERROR');
  const hard = join(w.root, 'lock-hardlink');
  linkSync(w.store.lock, hard);
  await refuses(acquireDoorLock(w.store.lock), 'DOOR_LOCK_ERROR');
  rmSync(hard);
  await refuses(acquireDoorLock(w.root), 'DOOR_LOCK_ERROR');
});

test('replacing the lock inode after acquisition is detected before the next journal write', async t => {
  const w = world(t);
  const lock = await acquireDoorLock(w.store.lock);
  lock.assertAlive();
  rmSync(w.store.lock);
  assert.throws(
    () => lock.assertAlive(),
    error => error.message === 'DOOR_LOCK_LOST'
  );
  writeFileSync(w.store.lock, '');
  assert.throws(
    () => lock.assertAlive(),
    error => error.message === 'DOOR_LOCK_LOST'
  );
});
