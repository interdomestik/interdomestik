import assert from 'node:assert/strict';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fold } from './release-identity/fold.mjs';
import { beginEntry, encode, endEntry, sha256 } from './release-identity/entry.mjs';
import { publish, readEntries } from './release-identity/journal.mjs';
import {
  crashAt,
  envelope,
  foldOf,
  hex,
  journalNames,
  step,
  world,
} from './release-identity-test-support.mjs';

const refuses = (promise, code) => assert.rejects(promise, error => error.message === code, code);
const diverges = (w, change) => {
  change();
  assert.throws(
    () => foldOf(w),
    error => error.message === 'STORE_DIVERGED' || /^JOURNAL_/u.test(error.message)
  );
};
const path = (w, name) => join(w.store.journal, name);
// `open` is not executable in this PR, but the v2 journal format still folds it: write the two
// entries of a committed open generation directly.
function publishOpen(w) {
  const begin = beginEntry(envelope(w, { action: 'open' }), hex('7'));
  const bytes = encode(begin);
  publish(w.store.journal, `${begin.generation}.begin`, bytes);
  const end = endEntry(begin, sha256(bytes), { outcome: 'committed' });
  publish(w.store.journal, `${begin.generation}.end`, encode(end));
}
const crashed = (w, action, point = 'after-begin') =>
  refuses(step(w, action, crashAt(point)), 'SIMULATED_CRASH');

test('an empty journal folds to closed at genesis and the fold is deterministic', t => {
  const w = world(t);
  const first = foldOf(w);
  assert.equal(first.state, 'closed');
  assert.equal(first.generation, 0);
  assert.equal(first.headSha256, hex('0'));
  assert.deepEqual(first.unresolved, []);
  assert.deepEqual(foldOf(w), first);
});

test('the forward path moves closed, fenced, fenced (contracted), verified, open', async t => {
  const w = world(t);
  await step(w, 'fence');
  assert.equal(foldOf(w).state, 'fenced');
  await step(w, 'contract');
  assert.equal(foldOf(w).state, 'fenced');
  assert.equal(foldOf(w).phase, 'contracted');
  await step(w, 'verify');
  assert.equal(foldOf(w).state, 'verified');
  assert.equal(foldOf(w).phase, null);
  await refuses(step(w, 'open'), 'OPEN_ACTION_REFUSED');
  publishOpen(w);
  const done = foldOf(w);
  assert.equal(done.state, 'open');
  assert.equal(done.generation, 4);
  assert.deepEqual(journalNames(w), [
    '1.begin',
    '1.end',
    '2.begin',
    '2.end',
    '3.begin',
    '3.end',
    '4.begin',
    '4.end',
  ]);
});

test('the entries replay to the same fold regardless of the order they are read in', async t => {
  const w = world(t);
  await step(w, 'fence');
  await step(w, 'contract');
  const entries = readEntries(w.store.journal);
  const reversed = new Map([...entries].reverse());
  assert.deepEqual(fold(reversed), fold(entries));
});

test('a refused or uncertain action closes the door; only a fence follows', async t => {
  const w = world(t);
  await step(w, 'fence');
  await step(w, 'verify', { outcome: { outcome: 'refused', code: 'PROBE_FAILED' } });
  assert.equal(foldOf(w).state, 'closed');
  assert.deepEqual(foldOf(w).unresolved, []);
  await refuses(step(w, 'verify'), 'ACTION_NOT_ALLOWED');
  await refuses(step(w, 'verify', { fields: { priorState: 'fenced' } }), 'PRIOR_STATE_MISMATCH');
  await step(w, 'fence');
  await step(w, 'verify', { outcome: { outcome: 'uncertain', code: 'PROVIDER_UNKNOWN' } });
  assert.equal(foldOf(w).state, 'closed');
  assert.equal(
    foldOf(w)
      .unresolved.map(u => u.generation)
      .join(),
    '4'
  );
});

test('actions outside the transition table are refused before a claim', async t => {
  const w = world(t);
  await refuses(step(w, 'contract'), 'ACTION_NOT_ALLOWED');
  await refuses(step(w, 'open'), 'OPEN_ACTION_REFUSED');
  await step(w, 'fence');
  await refuses(step(w, 'open'), 'OPEN_ACTION_REFUSED');
  await step(w, 'contract');
  await refuses(step(w, 'contract'), 'ACTION_NOT_ALLOWED');
  assert.equal(foldOf(w).generation, 2);
});

test('generation, prior head, state and fence episode are validated under the lock', async t => {
  const w = world(t);
  await step(w, 'fence');
  await refuses(step(w, 'contract', { fields: { generation: 5 } }), 'STALE_GENERATION');
  await refuses(step(w, 'contract', { fields: { generation: 1 } }), 'STALE_GENERATION');
  await refuses(step(w, 'contract', { fields: { priorHeadSha256: hex('9') } }), 'STALE_HEAD');
  await refuses(step(w, 'contract', { fields: { priorState: 'open' } }), 'PRIOR_STATE_MISMATCH');
  const other = {
    fenceId: 'other',
    writersInventorySha256: hex('c'),
    exclusionEvidenceSha256: hex('d'),
    exclusiveFrom: 5,
    exclusiveUntil: 6,
  };
  await refuses(
    step(w, 'verify', { fields: { fenceId: 'other', continuity: other } }),
    'FENCE_ID_MISMATCH'
  );
  await refuses(
    step(w, 'verify', { fields: { storeId: 'other-store' } }),
    'STORE_IDENTITY_MISMATCH'
  );
  await refuses(
    step(w, 'verify', { fields: { door: 'other.scratch.test' } }),
    'STORE_IDENTITY_MISMATCH'
  );
  assert.equal(foldOf(w).generation, 1);
});

test('a refused fence is not unresolved, but an unestablished contract refusal is', async t => {
  const w = world(t);
  await step(w, 'fence');
  await step(w, 'contract', {
    outcome: { outcome: 'refused', code: 'LEDGER_DIVERGED', ledgerPosition: 'at-expand' },
  });
  assert.deepEqual(foldOf(w).unresolved, []);
  await step(w, 'fence');
  await step(w, 'contract', { outcome: { outcome: 'refused', code: 'AUTHORITY_REFUSED' } });
  const unresolved = foldOf(w).unresolved;
  assert.equal(unresolved.length, 1);
  assert.equal(unresolved[0].generation, 4);
  assert.match(unresolved[0].manifestSha256, /^[a-f0-9]{64}$/u);
});

test('tampering with the journal is detected as a diverged store', async t => {
  const w = world(t);
  await step(w, 'fence');
  await step(w, 'contract');
  diverges(w, () => unlinkSync(path(w, '1.begin')));
  const w2 = world(t);
  await step(w2, 'fence');
  await step(w2, 'verify');
  diverges(w2, () => unlinkSync(path(w2, '1.end')));
  const w3 = world(t);
  await step(w3, 'fence');
  const original = readFileSync(path(w3, '1.begin'), 'utf8');
  diverges(w3, () =>
    writeFileSync(path(w3, '1.begin'), original.replace('"action":"fence"', '"action":"open "'))
  );
  const w4 = world(t);
  await step(w4, 'fence');
  diverges(w4, () =>
    writeFileSync(path(w4, '1.begin'), ` ${readFileSync(path(w4, '1.begin'), 'utf8')}`)
  );
  const w5 = world(t);
  await step(w5, 'fence');
  diverges(w5, () => writeFileSync(path(w5, '3.end'), readFileSync(path(w5, '1.end'))));
  const w6 = world(t);
  await step(w6, 'fence');
  diverges(w6, () => writeFileSync(path(w6, '2.begin'), readFileSync(path(w6, '1.begin'))));
});

test('crash recovery: only an exact fence resolves an unresolved generation, and the head is stable', async t => {
  const w = world(t);
  await step(w, 'fence');
  await crashed(w, 'contract');
  const before = foldOf(w);
  assert.deepEqual(
    before.unresolved.map(u => u.generation),
    [2]
  );
  await refuses(step(w, 'verify'), 'ACTION_NOT_ALLOWED');
  await refuses(step(w, 'fence', { fields: { resolves: [] } }), 'RESOLVES_MISMATCH');
  const [item] = before.unresolved;
  for (const bad of [
    { ...item, authSha256: hex('9') },
    { ...item, beginSha256: hex('9') },
    { ...item, manifestSha256: hex('9') },
    { ...item, generation: 1 },
  ]) {
    await refuses(step(w, 'fence', { fields: { resolves: [bad] } }), 'RESOLVES_MISMATCH');
  }
  const noManifest = {
    generation: item.generation,
    beginSha256: item.beginSha256,
    authSha256: item.authSha256,
  };
  await refuses(step(w, 'fence', { fields: { resolves: [noManifest] } }), 'RESOLVES_MISMATCH');
  assert.equal(journalNames(w).length, 3);
  await step(w, 'fence', { reconcile: () => Promise.resolve('at-expand') });
  const after = foldOf(w);
  assert.deepEqual(after.unresolved, []);
  assert.equal(after.state, 'fenced');
  assert.equal(after.phase, null);
});

test('a contract committed before the crash makes the resolving fence require verify next', async t => {
  const w = world(t);
  await step(w, 'fence');
  await crashed(w, 'contract', 'before-end');
  await step(w, 'fence', { reconcile: () => Promise.resolve('verified-committed') });
  assert.equal(foldOf(w).phase, 'contracted');
  await refuses(step(w, 'contract'), 'ACTION_NOT_ALLOWED');
  await step(w, 'verify');
  assert.equal(foldOf(w).state, 'verified');
});

test('an unconcluded reconciliation keeps the generation and the resolving fence unresolved', async t => {
  const w = world(t);
  await step(w, 'fence');
  await crashed(w, 'contract');
  const failing = {
    reconcile: () => Promise.reject(new Error('PROVIDER_DOWN')),
  };
  assert.equal((await step(w, 'fence', failing)).code, 'RECONCILIATION_UNCONCLUDED');
  assert.deepEqual(
    foldOf(w).unresolved.map(u => u.generation),
    [2, 3]
  );
  assert.equal((await step(w, 'fence')).code, 'RECONCILIATION_UNAVAILABLE');
  assert.equal(
    (await step(w, 'fence', { reconcile: () => Promise.resolve('maybe') })).code,
    'RECONCILIATION_UNCONCLUDED'
  );
  assert.deepEqual(
    foldOf(w).unresolved.map(u => u.generation),
    [2, 3, 4, 5]
  );
  await step(w, 'fence', { reconcile: () => Promise.resolve('at-expand') });
  assert.deepEqual(foldOf(w).unresolved, []);
  assert.equal(foldOf(w).state, 'fenced');
});

test('an interrupted resolver: the next fence must name both the old generation and the resolver', async t => {
  const w = world(t);
  await step(w, 'fence');
  await crashed(w, 'verify');
  await crashed(w, 'fence');
  const [old] = foldOf(w).unresolved;
  assert.deepEqual(
    foldOf(w).unresolved.map(u => u.generation),
    [2, 3]
  );
  assert.equal(journalNames(w).includes('2.end'), false);
  await refuses(step(w, 'fence', { fields: { resolves: [old] } }), 'RESOLVES_MISMATCH');
  await crashed(w, 'fence', 'before-effect');
  assert.deepEqual(
    foldOf(w).unresolved.map(u => u.generation),
    [2, 3, 4]
  );
  assert.equal(journalNames(w).includes('2.end') && journalNames(w).includes('3.end'), true);
  await refuses(step(w, 'verify'), 'ACTION_NOT_ALLOWED');
  await step(w, 'fence');
  assert.deepEqual(foldOf(w).unresolved, []);
  assert.equal(foldOf(w).state, 'fenced');
  assert.equal(foldOf(w).generation, 5);
});
