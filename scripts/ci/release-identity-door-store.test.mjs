import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs, { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { runDoor } from './release-identity/door.mjs';
import { peekStoreIdentity } from './release-identity/store.mjs';
import {
  doorSigner,
  envelope,
  journalNames,
  runInput,
  sign,
  signed,
  startRunner,
  world,
} from './release-identity-test-support.mjs';

const refuses = (promise, code) => assert.rejects(promise, error => error.message === code, code);
const spent = w => readdirSync(w.store.spent);
const run = (w, request, extra) => runDoor(runInput(w, request, extra));
const counting = () => {
  const state = { calls: 0 };
  state.executor = () => {
    state.calls += 1;
    return Promise.resolve({ outcome: 'committed' });
  };
  return state;
};

test('a scratch request aimed at a hosted store is refused before signature verification', async t => {
  const w = world(t, {
    storeId: 'store-hosted-1',
    door: 'door.hosted.test',
    environment: 'staging',
  });
  const request = sign({ ...envelope(w), storeId: 'store-hosted-1', door: 'door.hosted.test' });
  for (const signature of [Buffer.from('unsigned'), doorSigner.sign(request.bytes)]) {
    await refuses(run(w, { ...request, signature }), 'HOSTED_ACTION_REFUSED');
  }
  assert.deepEqual(spent(w), []);
});

test('identity reads accept 1 KiB and stop at the first excess byte even on short reads', t => {
  const w = world(t);
  const file = join(w.storeDir, 'identity.json');
  const valid = readFileSync(file, 'utf8').padEnd(1024);
  const peek = () => peekStoreIdentity(w.root, w.storeDir);
  writeFileSync(file, valid);
  assert.equal(peek().environment, 'scratch');

  writeFileSync(file, valid + ' '.repeat(8192));
  assert.throws(peek, /STORE_IDENTITY_MISSING_OR_SIZE/u);

  // Simulate growth after the descriptor check. The observed size alone cannot bound the read.
  const { fstatSync, readSync } = fs;
  const wholeFile = t.mock.method(fs, 'readFileSync');
  const stats = t.mock.method(fs, 'fstatSync', fd => {
    const stat = fstatSync(fd);
    stat.size = 1024;
    return stat;
  });
  let total = 0;
  t.mock.method(fs, 'readSync', (fd, buffer, offset, length) => {
    const count = readSync(fd, buffer, offset, Math.min(length, 73));
    total += count;
    return count;
  });
  syncBuiltinESMExports();
  try {
    assert.throws(peek, /STORE_IDENTITY_MISSING_OR_SIZE/u);
    assert.equal(wholeFile.mock.callCount(), 0);
    assert.equal(stats.mock.callCount(), 1);
    assert.equal(total, 1025);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('a FIFO identity without a writer is refused before verification without blocking', async t => {
  const w = world(t);
  const file = join(w.storeDir, 'identity.json');
  const request = { ...signed(w), signature: Buffer.from('unsigned') };
  rmSync(file);
  execFileSync('/usr/bin/mkfifo', [file]);
  // A blocking open would hang the test process itself. Bound it in a disposable runner.
  const runner = startRunner(w, request);
  assert.deepEqual(await runner.finish(5000), { code: 2, signal: null });
  assert.deepEqual(runner.lines, ['ERROR STORE_IDENTITY_MISSING_OR_SIZE']);
  assert.deepEqual(spent(w), []);
  assert.deepEqual(journalNames(w), []);
});

test('buffer type and length are checked before anything is copied', async t => {
  const w = world(t);
  const request = signed(w);
  const huge = Buffer.alloc(20_000_000, 32);
  const hugeSignature = Buffer.alloc(1_000_000, 32);
  const original = Buffer.from;
  const copied = [];
  Buffer.from = function from(value, ...rest) {
    if (value === huge || value === hugeSignature) copied.push(value.length);
    return original.call(this, value, ...rest);
  };
  let first;
  let second;
  try {
    first = run(w, { ...request, bytes: huge });
    second = run(w, { ...request, signature: hugeSignature });
  } finally {
    Buffer.from = original;
  }
  await refuses(first, 'SIGNED_BYTES_MISSING_OR_SIZE');
  await refuses(second, 'SIGNATURE_MISSING_OR_SIZE');
  assert.deepEqual(copied, []);
});

test('the store is classified before any verification for every action and layout', async t => {
  const hosted = { storeId: 'store-hosted-1', door: 'door.hosted.test', environment: 'staging' };
  const w = world(t, hosted);
  const effects = counting();
  const forged = Buffer.from('unsigned');
  const aimed = { storeId: 'store-hosted-1', door: 'door.hosted.test' };
  for (const action of ['open', 'fence', 'verify', 'contract', 'restore']) {
    const request = sign({ ...envelope(w, { action }), ...aimed });
    await refuses(
      run(w, { ...request, signature: forged }, { executor: effects.executor }),
      'HOSTED_ACTION_REFUSED'
    );
  }
  rmSync(w.store.spent, { recursive: true });
  const fence = sign({ ...envelope(w), ...aimed });
  await refuses(run(w, { ...fence, signature: forged }), 'HOSTED_ACTION_REFUSED');
  assert.equal(effects.calls, 0);
  assert.deepEqual(journalNames(w), []);
  // An unreadable or incomplete identity is refused with its own code, still before verification.
  rmSync(join(w.storeDir, 'identity.json'));
  await refuses(run(w, { ...fence, signature: forged }), 'STORE_IDENTITY_MISSING_OR_SIZE');
});
