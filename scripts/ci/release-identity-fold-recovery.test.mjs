import assert from 'node:assert/strict';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { beginEntry, encode, sha256 } from './release-identity/entry.mjs';
import { validateClaim } from './release-identity/claim.mjs';
import { publish, readEntries } from './release-identity/journal.mjs';
import {
  crashAt,
  envelope,
  foldOf,
  hex,
  IDENTITY,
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
const crashed = (w, action, point = 'after-begin') =>
  refuses(step(w, action, crashAt(point)), 'SIMULATED_CRASH');

const OTHER_TARGET = {
  doorRecordSha256: hex('a'),
  deploymentId: 'dpl_other',
  configSha256: hex('b'),
};

test('the begin entry carries the signed target and a contracted target must be verified', async t => {
  const w = world(t);
  await step(w, 'fence');
  await step(w, 'contract');
  const begin = JSON.parse(readFileSync(path(w, '2.begin'), 'utf8'));
  assert.deepEqual(begin.target, {
    doorRecordSha256: hex('a'),
    deploymentId: 'dpl_scratch',
    configSha256: hex('b'),
  });
  assert.equal(JSON.stringify(foldOf(w).contractedTarget), JSON.stringify(begin.target));
  await refuses(step(w, 'verify', { fields: { target: OTHER_TARGET } }), 'TARGET_MISMATCH');
  assert.equal(foldOf(w).generation, 2);
  await step(w, 'verify');
  assert.equal(foldOf(w).state, 'verified');
  assert.equal(foldOf(w).contractedTarget, null);
});

test('recovery restores the contracted target and the next verify must match it', async t => {
  const w = world(t);
  await step(w, 'fence');
  await crashed(w, 'contract', 'before-end');
  const contracted = JSON.parse(readFileSync(path(w, '2.begin'), 'utf8')).target;
  await step(w, 'fence', { reconcile: () => Promise.resolve('verified-committed') });
  assert.equal(foldOf(w).phase, 'contracted');
  assert.equal(JSON.stringify(foldOf(w).contractedTarget), JSON.stringify(contracted));
  await refuses(step(w, 'verify', { fields: { target: OTHER_TARGET } }), 'TARGET_MISMATCH');
  await step(w, 'verify');
  assert.equal(foldOf(w).state, 'verified');
});

test('a verify entry for another target than the contracted one diverges the store', async t => {
  const w = world(t);
  await step(w, 'fence');
  await step(w, 'contract');
  const begin = beginEntry(
    envelope(w, { action: 'verify', fields: { target: OTHER_TARGET } }),
    hex('7')
  );
  publish(w.store.journal, '3.begin', encode(begin));
  assert.throws(() => foldOf(w), /STORE_DIVERGED/u);
});

test('a resolver is bound to the exact conclusion it closed: removing that .end diverges the store', async t => {
  const w = world(t);
  await step(w, 'fence');
  await crashed(w, 'verify');
  await step(w, 'fence');
  const settled = foldOf(w);
  assert.deepEqual(settled.unresolved, []);
  const resolver = JSON.parse(readFileSync(path(w, '3.end'), 'utf8'));
  assert.equal(resolver.resolved[0].endSha256, sha256(readFileSync(path(w, '2.end'))));
  diverges(w, () => unlinkSync(path(w, '2.end')));
});

// Each failed resolution leaves its own fence unresolved, so a broken reconciler grows the set.
async function growUnresolved(w, count) {
  await step(w, 'fence');
  await crashed(w, 'contract');
  const failing = { reconcile: () => Promise.reject(new Error('PROVIDER_DOWN')) };
  for (let i = 0; i < count; i += 1) {
    assert.equal((await step(w, 'fence', failing)).code, 'RECONCILIATION_UNCONCLUDED');
  }
}

test('at the unresolved cap the largest recovery still fits and succeeds', async t => {
  const w = world(t);
  await growUnresolved(w, 31);
  assert.equal(foldOf(w).unresolved.length, 32);
  await step(w, 'fence', { reconcile: () => Promise.resolve('at-expand') });
  assert.deepEqual(foldOf(w).unresolved, []);
  assert.equal(foldOf(w).state, 'fenced');
});

test('a failed or interrupted recovery at the cap leaves the same set, so recovery stays possible', async t => {
  const w = world(t);
  await growUnresolved(w, 31);
  assert.equal(foldOf(w).unresolved.length, 32);
  const failing = { reconcile: () => Promise.reject(new Error('PROVIDER_DOWN')) };
  assert.equal((await step(w, 'fence', failing)).code, 'RECONCILIATION_UNCONCLUDED');
  assert.equal(foldOf(w).unresolved.length, 32);
  await refuses(step(w, 'fence', crashAt('after-begin')), 'SIMULATED_CRASH');
  assert.equal(foldOf(w).unresolved.length, 32);
  await step(w, 'fence', { reconcile: () => Promise.resolve('at-expand') });
  assert.deepEqual(foldOf(w).unresolved, []);
  assert.equal(foldOf(w).state, 'fenced');
});

test('restore cannot clear a contracted target before it is verified', async t => {
  const w = world(t);
  await step(w, 'fence');
  await crashed(w, 'contract', 'before-end');
  await step(w, 'fence', { reconcile: () => Promise.resolve('verified-committed') });
  await refuses(step(w, 'restore', { fields: { target: OTHER_TARGET } }), 'ACTION_NOT_ALLOWED');
  await refuses(step(w, 'restore'), 'ACTION_NOT_ALLOWED');
  assert.equal(foldOf(w).phase, 'contracted');
  await refuses(step(w, 'verify', { fields: { target: OTHER_TARGET } }), 'TARGET_MISMATCH');
  await step(w, 'verify');
  assert.equal(foldOf(w).state, 'verified');
});

// The journal as stored, padded with inert names up to `size` entries (only the count matters).
const padded = (w, size) => {
  const entries = readEntries(w.store.journal);
  for (let i = 0; entries.size < size; i += 1) entries.set(`pad${i}`, Buffer.alloc(0));
  return entries;
};
const admits = (w, size) => {
  const folded = foldOf(w);
  const request = envelope(w);
  return validateClaim(request, { identity: IDENTITY }, folded, padded(w, size));
};
const tooLarge = (w, size) =>
  assert.throws(
    () => admits(w, size),
    error => error.message === 'JOURNAL_TOO_LARGE'
  );

test('a fresh recovery funds a retry even when its predecessor has no conclusion', async t => {
  const w = world(t);
  await growUnresolved(w, 0);
  assert.equal(foldOf(w).unresolved.length, 1);
  admits(w, 4096 - 3 - 2);
  tooLarge(w, 4096 - 3 - 2 + 1);
});

test('the retry spends the reservation whether the failed resolver named 31 or 32', async t => {
  const w = world(t);
  await growUnresolved(w, 31);
  // The failed resolver joined the original 31. Only the interrupted contract lacks an end.
  assert.equal(foldOf(w).unresolved.length, 32);
  admits(w, 4096 - 3);
  tooLarge(w, 4096 - 3 + 1);
  await step(w, 'fence', { reconcile: () => Promise.reject(new Error('PROVIDER_DOWN')) });
  // A resolver of 32 does not join the set. Its refusal leaves the same three entries to fund.
  assert.equal(foldOf(w).unresolved.length, 32);
  admits(w, 4096 - 3);
  tooLarge(w, 4096 - 3 + 1);
});

test('an interrupted at-limit recovery can be retried at the journal boundary', async t => {
  const w = world(t);
  await growUnresolved(w, 31);
  await refuses(step(w, 'fence', crashAt('after-begin')), 'SIMULATED_CRASH');
  assert.equal(foldOf(w).unresolved.length, 32);
  admits(w, 4096 - 3);
  tooLarge(w, 4096 - 3 + 1);
  await step(w, 'fence', { reconcile: () => Promise.resolve('at-expand') });
  assert.deepEqual(foldOf(w).unresolved, []);
});

test('an at-limit recovery interrupted after its executor returned is repeated by the next fence', async t => {
  const w = world(t);
  await growUnresolved(w, 31);
  let effects = 0;
  const executor = () => {
    effects += 1;
    return Promise.resolve({ outcome: 'committed' });
  };
  const reconcile = () => Promise.resolve('at-expand');
  await refuses(
    step(w, 'fence', { reconcile, executor, ...crashAt('before-end') }),
    'SIMULATED_CRASH'
  );
  assert.equal(effects, 1);
  assert.equal(foldOf(w).state, 'closed');
  assert.equal(foldOf(w).unresolved.length, 32);
  await step(w, 'fence', { reconcile, executor });
  assert.equal(effects, 2);
  assert.equal(foldOf(w).state, 'fenced');
  assert.deepEqual(foldOf(w).unresolved, []);
});

test('the contract documents the 32-generation resolver exception', () => {
  const doc = readFileSync(join(import.meta.dirname, 'release-identity', 'MODULE.md'), 'utf8');
  assert.match(doc, /Exception to "a failed resolver stays unresolved"/u);
  assert.match(doc, /repeats\s+the\s+fence\s+effect/u);
});
