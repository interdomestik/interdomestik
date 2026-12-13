import nodeFs from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { resolveReleasePath } from '../../../packages/database/src/release-migration-path.mts';
import { fail } from './errors.mjs';
import { MAX_ENTRY_BYTES, MAX_JOURNAL_ENTRIES } from './schema.mjs';

const { O_RDONLY, O_DIRECTORY, O_NOFOLLOW } = nodeFs.constants;
const NAME = /^[1-9]\d{0,8}\.(?:begin|end)$/u;

// `io` is the only seam to the filesystem; tests replace single calls to prove failures and
// mutations. Production always uses node:fs.
export const defaultIo = nodeFs;

export function checkDirectory(directory, io = defaultIo) {
  let fd;
  try {
    fd = io.openSync(directory, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
    const stat = io.fstatSync(fd);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700)
      fail('JOURNAL_DIRECTORY_REJECTED');
  } catch (error) {
    if (error.message === 'JOURNAL_DIRECTORY_REJECTED') throw error;
    fail('JOURNAL_DIRECTORY_REJECTED');
  } finally {
    if (fd !== undefined) io.closeSync(fd);
  }
}

function syncDirectory(directory, io) {
  let fd;
  try {
    fd = io.openSync(directory, O_RDONLY | O_DIRECTORY);
    io.fsyncSync(fd);
  } catch {
    fail('JOURNAL_SYNC_FAILED');
  } finally {
    if (fd !== undefined) io.closeSync(fd);
  }
}

// writeSync may write fewer bytes than asked. Loop until everything is written; a write that
// makes no progress (or claims more than was left) fails closed.
function writeAll(io, fd, bytes) {
  let offset = 0;
  while (offset < bytes.length) {
    const written = io.writeSync(fd, bytes, offset, bytes.length - offset);
    if (!Number.isSafeInteger(written) || written <= 0 || written > bytes.length - offset)
      fail('JOURNAL_WRITE_FAILED');
    offset += written;
  }
}

// temp file -> fsync -> link() -> fsync directory. link() is the no-overwrite primitive: a second
// publication of the same name fails with EEXIST and never touches the first entry. Returns
// false when the name already exists. A directory-sync failure after the link is reported as
// JOURNAL_SYNC_FAILED: the entry may exist, so the caller must stop and treat the state as unknown.
export function publish(directory, name, bytes, io = defaultIo) {
  if (!NAME.test(name) || !Buffer.isBuffer(bytes) || bytes.length > MAX_ENTRY_BYTES)
    fail('JOURNAL_ENTRY_REJECTED');
  const temp = join(directory, `.tmp.${process.pid}.${randomBytes(6).toString('hex')}.${name}`);
  let linked = false;
  try {
    const fd = io.openSync(temp, 'wx', 0o600);
    try {
      writeAll(io, fd, bytes);
      io.fsyncSync(fd);
    } finally {
      io.closeSync(fd);
    }
    // What is linked must be exactly what was meant to be written.
    if (Buffer.compare(io.readFileSync(temp), bytes) !== 0) fail('JOURNAL_WRITE_FAILED');
    try {
      io.linkSync(temp, join(directory, name));
      linked = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  } catch {
    fail('JOURNAL_WRITE_FAILED');
  } finally {
    try {
      io.unlinkSync(temp);
    } catch {
      // A leftover temp file is ignored by the fold; it is never an entry.
    }
  }
  if (linked) syncDirectory(directory, io);
  return linked;
}

// Every journal entry by name. Anything that is neither an entry nor a runner temp file means the
// store was touched by something else and is refused.
export function readEntries(directory, io = defaultIo) {
  const names = io.readdirSync(directory).filter(name => !name.startsWith('.tmp.'));
  if (names.length > MAX_JOURNAL_ENTRIES) fail('JOURNAL_TOO_LARGE');
  const entries = new Map();
  for (const name of names) {
    if (!NAME.test(name)) fail('JOURNAL_UNEXPECTED_ENTRY');
    let bytes;
    try {
      const file = resolveReleasePath(directory, join(directory, name), { noSymlink: true });
      bytes = io.readFileSync(file, { flag: O_RDONLY | O_NOFOLLOW });
    } catch {
      fail('JOURNAL_ENTRY_REJECTED');
    }
    if (bytes.length === 0 || bytes.length > MAX_ENTRY_BYTES) fail('JOURNAL_ENTRY_REJECTED');
    entries.set(name, bytes);
  }
  return entries;
}
