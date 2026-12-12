import assert from 'node:assert/strict';
import nodeFs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkDirectory, publish, readEntries } from './release-identity/journal.mjs';
import { world } from './release-identity-test-support.mjs';

const refuses = (fn, code) => assert.throws(fn, error => error.message === code, code);
const names = dir => nodeFs.readdirSync(dir).sort();

// Recording seam over node:fs: every filesystem call the publisher makes, in order.
function recorder(over = {}) {
  const calls = [];
  const io = { ...nodeFs };
  for (const name of [
    'openSync',
    'writeSync',
    'fsyncSync',
    'closeSync',
    'linkSync',
    'unlinkSync',
  ]) {
    io[name] = (...args) => {
      const label = name === 'openSync' && typeof args[1] !== 'string' ? 'openDir' : name;
      calls.push(label);
      return (over[name] ?? nodeFs[name])(...args);
    };
  }
  return { io, calls };
}

// The primitive under test: publishing over an existing name must fail and keep the first bytes.
function checkNoOverwrite(io, dir) {
  nodeFs.writeFileSync(join(dir, '7.begin'), 'first');
  const published = publish(dir, '7.begin', Buffer.from('second'), io);
  assert.equal(published, false);
  assert.equal(nodeFs.readFileSync(join(dir, '7.begin'), 'utf8'), 'first');
}

test('publication order is temp fsync, link, then directory fsync', t => {
  const w = world(t);
  const { io, calls } = recorder();
  assert.equal(publish(w.store.journal, '1.begin', Buffer.from('{}'), io), true);
  assert.deepEqual(calls, [
    'openSync',
    'writeSync',
    'fsyncSync',
    'closeSync',
    'linkSync',
    'unlinkSync',
    'openDir',
    'fsyncSync',
    'closeSync',
  ]);
  assert.deepEqual(names(w.store.journal), ['1.begin']);
});

test('link() is a no-overwrite primitive: a prepopulated name yields EEXIST and keeps its bytes', t => {
  const w = world(t);
  const dir = w.store.journal;
  nodeFs.writeFileSync(join(dir, 'a'), 'original');
  nodeFs.writeFileSync(join(dir, 'b'), 'conflicting');
  assert.throws(() => nodeFs.linkSync(join(dir, 'b'), join(dir, 'a')), { code: 'EEXIST' });
  assert.equal(nodeFs.readFileSync(join(dir, 'a'), 'utf8'), 'original');
  checkNoOverwrite(nodeFs, dir);
  assert.deepEqual(
    names(dir).filter(n => n.startsWith('.tmp.')),
    []
  );
});

test('mutation: replacing link() with an ordinary copy is caught by the no-overwrite check', t => {
  const w = world(t);
  const overwriting = { ...nodeFs, linkSync: (from, to) => nodeFs.copyFileSync(from, to) };
  assert.throws(() => checkNoOverwrite(overwriting, w.store.journal), assert.AssertionError);
});

test('a fsync failure of the entry file publishes nothing and leaves no temp file', t => {
  const w = world(t);
  const { io } = recorder({
    fsyncSync: () => {
      throw new Error('EIO');
    },
  });
  refuses(() => publish(w.store.journal, '1.begin', Buffer.from('{}'), io), 'JOURNAL_WRITE_FAILED');
  assert.deepEqual(names(w.store.journal), []);
});

test('a write or link failure other than EEXIST publishes nothing', t => {
  const w = world(t);
  const failingWrite = recorder({
    writeSync: () => {
      throw new Error('ENOSPC');
    },
  });
  refuses(
    () => publish(w.store.journal, '1.begin', Buffer.from('{}'), failingWrite.io),
    'JOURNAL_WRITE_FAILED'
  );
  const failingLink = recorder({
    linkSync: () => {
      throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    },
  });
  refuses(
    () => publish(w.store.journal, '1.begin', Buffer.from('{}'), failingLink.io),
    'JOURNAL_WRITE_FAILED'
  );
  assert.deepEqual(names(w.store.journal), []);
});

test('a directory fsync failure after the link is reported as unknown state, not success', t => {
  const w = world(t);
  let syncs = 0;
  const { io } = recorder({
    fsyncSync: fd => {
      syncs += 1;
      if (syncs === 2) throw new Error('EIO');
      return nodeFs.fsyncSync(fd);
    },
  });
  refuses(() => publish(w.store.journal, '1.begin', Buffer.from('{}'), io), 'JOURNAL_SYNC_FAILED');
  assert.deepEqual(names(w.store.journal), ['1.begin']);
});

test('an interrupted publication leaves only an ignorable temp file, never an entry', t => {
  const w = world(t);
  nodeFs.writeFileSync(join(w.store.journal, '.tmp.123.abcdef.1.begin'), 'partial');
  assert.equal(readEntries(w.store.journal).size, 0);
  publish(w.store.journal, '1.begin', Buffer.from('{}'));
  assert.deepEqual([...readEntries(w.store.journal).keys()], ['1.begin']);
});

test('entry names and sizes are bounded; foreign files refuse the whole journal', t => {
  const w = world(t);
  const dir = w.store.journal;
  refuses(() => publish(dir, '0.begin', Buffer.from('{}')), 'JOURNAL_ENTRY_REJECTED');
  refuses(() => publish(dir, '1.middle', Buffer.from('{}')), 'JOURNAL_ENTRY_REJECTED');
  refuses(() => publish(dir, '../1.begin', Buffer.from('{}')), 'JOURNAL_ENTRY_REJECTED');
  refuses(() => publish(dir, '1.begin', Buffer.alloc(8193)), 'JOURNAL_ENTRY_REJECTED');
  refuses(() => publish(dir, '1.begin', 'text'), 'JOURNAL_ENTRY_REJECTED');
  nodeFs.writeFileSync(join(dir, 'notes.txt'), 'x');
  refuses(() => readEntries(dir), 'JOURNAL_UNEXPECTED_ENTRY');
});

test('an empty or oversized stored entry is refused when read', t => {
  const w = world(t);
  nodeFs.writeFileSync(join(w.store.journal, '1.begin'), '');
  refuses(() => readEntries(w.store.journal), 'JOURNAL_ENTRY_REJECTED');
  nodeFs.writeFileSync(join(w.store.journal, '1.begin'), Buffer.alloc(9000, 97));
  refuses(() => readEntries(w.store.journal), 'JOURNAL_ENTRY_REJECTED');
});

test('the journal directory must be an owner-only real directory', t => {
  const root = nodeFs.mkdtempSync(join(tmpdir(), 'release-identity-dir-'));
  t.after(() => nodeFs.rmSync(root, { recursive: true, force: true }));
  const loose = join(root, 'loose');
  nodeFs.mkdirSync(loose, { mode: 0o755 });
  nodeFs.chmodSync(loose, 0o755);
  refuses(() => checkDirectory(loose), 'JOURNAL_DIRECTORY_REJECTED');
  refuses(() => checkDirectory(join(root, 'missing')), 'JOURNAL_DIRECTORY_REJECTED');
  const file = join(root, 'file');
  nodeFs.writeFileSync(file, 'x', { mode: 0o600 });
  refuses(() => checkDirectory(file), 'JOURNAL_DIRECTORY_REJECTED');
  const link = join(root, 'link');
  nodeFs.symlinkSync(root, link);
  refuses(() => checkDirectory(link), 'JOURNAL_DIRECTORY_REJECTED');
  const good = join(root, 'good');
  nodeFs.mkdirSync(good, { mode: 0o700 });
  checkDirectory(good);
});
