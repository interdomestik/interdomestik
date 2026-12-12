import assert from 'node:assert/strict';
import nodeFs, { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { validateClaim } from './release-identity/claim.mjs';
import { runDoor } from './release-identity/door.mjs';
import { sha256 } from './release-identity/entry.mjs';
import {
  IDENTITY,
  crashAt,
  doorSigner,
  envelope,
  foldOf,
  hex,
  journalNames,
  runInput,
  sign,
  signed,
  step,
  world,
} from './release-identity-test-support.mjs';

const refuses = (promise, code) => assert.rejects(promise, error => error.message === code, code);
const spent = w => readdirSync(w.store.spent);
const nodeIo = () => ({ ...nodeFs });
const run = (w, request, extra) => runDoor(runInput(w, request, extra));

const counting = () => {
  const state = { calls: 0 };
  state.executor = () => {
    state.calls += 1;
    return Promise.resolve({ outcome: 'committed' });
  };
  return state;
};

test('open is parseable but never executable: refused before dispatch, nonce and journal', async t => {
  const w = world(t);
  await step(w, 'fence');
  await step(w, 'verify');
  const names = journalNames(w);
  const nonces = spent(w).length;
  const effects = counting();
  const request = signed(w, { action: 'open' });
  await refuses(run(w, request, { executor: effects.executor }), 'OPEN_ACTION_REFUSED');
  assert.equal(effects.calls, 0);
  assert.deepEqual(journalNames(w), names);
  assert.equal(spent(w).length, nonces);
  const forged = { ...request, signature: doorSigner.sign(request.bytes) };
  await refuses(run(w, forged, { executor: effects.executor }), 'OPEN_ACTION_REFUSED');
  assert.equal(foldOf(w).state, 'verified');
});

test('a hosted request is refused before any signature verification, even with an executor', async t => {
  for (const environment of ['staging', 'production']) {
    const w = world(t, { storeId: 'store-hosted-1', door: 'door.hosted.test', environment });
    const effects = counting();
    const hosted = sign({
      ...envelope(w),
      environment,
      storeId: 'store-hosted-1',
      door: 'door.hosted.test',
    });
    const forged = { ...hosted, signature: doorSigner.sign(hosted.bytes) };
    const unsigned = { ...hosted, signature: Buffer.from('unsigned') };
    for (const request of [forged, unsigned, hosted]) {
      await refuses(run(w, request, { executor: effects.executor }), 'HOSTED_ACTION_REFUSED');
    }
    assert.equal(effects.calls, 0);
    assert.deepEqual(journalNames(w), []);
    assert.deepEqual(spent(w), []);
  }
});

test('a scratch envelope aimed at a hosted store is refused before a nonce is spent', async t => {
  for (const environment of ['staging', 'production']) {
    const w = world(t, { storeId: 'store-hosted-1', door: 'door.hosted.test', environment });
    const effects = counting();
    const request = sign({ ...envelope(w), storeId: 'store-hosted-1', door: 'door.hosted.test' });
    await refuses(run(w, request, { executor: effects.executor }), 'HOSTED_ACTION_REFUSED');
    assert.equal(effects.calls, 0);
    assert.deepEqual(spent(w), []);
    assert.deepEqual(journalNames(w), []);
  }
  const w = world(t);
  const request = sign({ ...envelope(w), storeId: 'another-store' });
  await refuses(run(w, request), 'STORE_IDENTITY_MISMATCH');
  assert.deepEqual(spent(w), []);
});

test('the audited digest is of the authenticated bytes even if the caller reuses its buffer', async t => {
  const w = world(t);
  const request = signed(w);
  const original = Buffer.from(request.bytes);
  const reused = Buffer.from(request.bytes);
  const signatureReused = Buffer.from(request.signature);
  const acquire = () => {
    reused.fill(0x20);
    signatureReused.fill(0x20);
    return Promise.resolve({ assertAlive() {} });
  };
  await run(w, { ...request, bytes: reused, signature: signatureReused }, { acquire });
  const begin = JSON.parse(readFileSync(join(w.store.journal, '1.begin'), 'utf8'));
  assert.equal(begin.authSha256, sha256(original));
});

// A lock that reports itself lost once `lost()` is switched on by the test.
const losable = () => {
  const state = { gone: false };
  state.acquire = () =>
    Promise.resolve({
      assertAlive() {
        if (state.gone) throw new Error('DOOR_LOCK_LOST');
      },
    });
  return state;
};

test('the lock is re-checked after the hook that precedes the effect and the conclusion', async t => {
  for (const [point, effectCalls, names] of [
    ['before-effect', 0, ['1.begin']],
    ['before-end', 1, ['1.begin']],
  ]) {
    const w = world(t);
    const lock = losable();
    const effects = counting();
    const hooks = {
      point: name => {
        if (name === point) lock.gone = true;
      },
    };
    await refuses(
      run(w, signed(w), { acquire: lock.acquire, hooks, executor: effects.executor }),
      'DOOR_LOCK_LOST'
    );
    assert.equal(effects.calls, effectCalls, point);
    assert.deepEqual(journalNames(w), names, point);
  }
});

test('a lock lost during reconciliation stops every later write and effect', async t => {
  const w = world(t);
  await step(w, 'fence');
  await refuses(step(w, 'contract', crashAt('after-begin')), 'SIMULATED_CRASH');
  const lock = losable();
  const effects = counting();
  const reconcile = () => {
    lock.gone = true;
    return Promise.resolve('at-expand');
  };
  const before = journalNames(w);
  await refuses(
    step(w, 'fence', { acquire: lock.acquire, reconcile, executor: effects.executor }),
    'DOOR_LOCK_LOST'
  );
  assert.equal(effects.calls, 0);
  assert.deepEqual(journalNames(w), [...before, '3.begin']);
});

test('a zero-byte or short journal write never lets the executor run', async t => {
  for (const writeSync of [() => 0, (fd, buffer, offset, length) => length]) {
    const w = world(t);
    const effects = counting();
    const io = { ...nodeIo(), writeSync };
    await refuses(run(w, signed(w), { io, executor: effects.executor }), 'JOURNAL_WRITE_FAILED');
    assert.equal(effects.calls, 0);
    assert.deepEqual(journalNames(w), []);
  }
});

test('a commit is reported only if the stored journal still reads within its limits', async t => {
  const w = world(t);
  let reads = 0;
  const io = {
    ...nodeIo(),
    readdirSync: (...args) => {
      reads += 1;
      return reads === 1
        ? nodeFs.readdirSync(...args)
        : Array.from({ length: 4097 }, (_, i) => `${i + 1}.begin`);
    },
  };
  await refuses(run(w, signed(w), { io }), 'JOURNAL_TOO_LARGE');
});

const names = n => new Map(Array.from({ length: n }, (_, i) => [`${i + 1}.x`, Buffer.alloc(0)]));

test('journal capacity is budgeted from the entries a claim will actually add', t => {
  const w = world(t);
  const store = { identity: IDENTITY };
  const folded = {
    storeId: null,
    state: 'closed',
    phase: null,
    generation: 0,
    headSha256: hex('0'),
    unresolved: [],
    fenceIds: new Set(),
  };
  const ordinary = envelope(w);
  validateClaim(ordinary, store, folded, names(4096 - 5));
  assert.throws(
    () => validateClaim(ordinary, store, folded, names(4096 - 4)),
    /JOURNAL_TOO_LARGE/u
  );
  const crowded = { ...folded, unresolved: Array.from({ length: 33 }, () => item(1)) };
  assert.throws(() => validateClaim(ordinary, store, crowded, names(0)), /TOO_MANY_UNRESOLVED/u);
  // Twelve unresolved generations that already have a conclusion: the recovery adds two entries.
  const items = Array.from({ length: 12 }, (_, i) => item(i + 1));
  const recovery = { ...ordinary, generation: 13, resolves: items };
  const pending = { ...folded, generation: 12, unresolved: items };
  const request = { ...recovery, priorHeadSha256: pending.headSha256 };
  const withEnds = n => {
    const map = names(n - 12);
    for (const { generation } of items) map.set(`${generation}.end`, Buffer.alloc(0));
    return map;
  };
  validateClaim(request, store, pending, withEnds(4084));
  validateClaim(request, store, pending, withEnds(4094));
  assert.throws(() => validateClaim(request, store, pending, withEnds(4095)), /JOURNAL_TOO_LARGE/u);
  // Without conclusions each named generation also needs an abandoned `.end`.
  validateClaim(request, store, pending, names(4096 - 14));
  assert.throws(
    () => validateClaim(request, store, pending, names(4096 - 13)),
    /JOURNAL_TOO_LARGE/u
  );
});

function item(generation) {
  return { generation, beginSha256: hex('a'), authSha256: hex('b') };
}

test('a commit is reported only if the reread holds this generation exactly', async t => {
  const w = world(t);
  let reads = 0;
  const io = {
    ...nodeIo(),
    readdirSync: (...args) => {
      reads += 1;
      const list = nodeFs.readdirSync(...args);
      return reads === 1 ? list : list.filter(name => name !== '1.end');
    },
  };
  await refuses(run(w, signed(w), { io }), 'STORE_DIVERGED');
});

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
