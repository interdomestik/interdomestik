import assert from 'node:assert/strict';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { beginEntry, encode, sha256 } from './release-identity/entry.mjs';
import { publish } from './release-identity/journal.mjs';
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
