import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { validateClaim } from './release-identity/claim.mjs';
import { encode } from './release-identity/entry.mjs';
import { readEntries } from './release-identity/journal.mjs';
import { evaluateQualification as evaluate } from './release-identity/qualification.mjs';
import {
  invalidCompatibility,
  qualificationRequest,
  recordTarget,
  refusedFenceEnd,
  resignQualification as resign,
  restoreRequest as restore,
  rollbackFixture,
  successorRelease,
} from './release-identity-test-record.mjs';
import { crashAt, foldOf, hex, step, world } from './release-identity-test-support.mjs';
const target = release => recordTarget(release.expected.record);
const digest = release => target(release).doorRecordSha256;
const hold = (input, code) => assert.deepEqual(evaluate(input), { status: 'HOLD', code });
const eligible = (input, status, release) =>
  assert.deepEqual(evaluate(input), { status, target: target(release) });
function restored({ input }, release, via = null) {
  assert.deepEqual(evaluate(input), {
    status: via ? 'RESTORE_ELIGIBLE' : 'REVERIFY_ELIGIBLE',
    target: target(release),
    viaDoorRecordSha256: via,
  });
}
test('B01 completed A1 verifies directly and refuses replay or divergent journals', async t => {
  const w = world(t);
  const { first, journal } = rollbackFixture();
  assert.equal(journal.entries.length, 137);
  assert.equal(journal.entries.at(-1).tag, '0136_wp07_lead_payment_sale');
  assert.equal(
    first.expected.record.ledgerSha256,
    '311a703d291443d2486c468ea96ca3eef9eb97afdca8140f09e93e78907d1014'
  );
  await step(w, 'fence');
  const request = (action, count) =>
    qualificationRequest(w, first, journal, { action, count }).input;
  const input = request('verify');
  eligible(input, 'VERIFY_ELIGIBLE', first);
  const entries = [...input.entries];
  eligible({ ...input, entries: new Map(entries.toReversed()) }, 'VERIFY_ELIGIBLE', first);
  const refused = refusedFenceEnd(input.entries.get('1.end'));
  const aliased = [['01.end', refused], ...entries];
  for (const order of [aliased, aliased.toReversed()])
    hold({ ...input, entries: new Map(order) }, 'DOOR_ENTRIES_INVALID');
  const duplicate = new Map(entries);
  duplicate[Symbol.iterator] = () => [['1.end', refused], ...entries].values();
  hold({ ...input, entries: duplicate }, 'DOOR_ENTRIES_INVALID');
  hold(request('restore'), 'HISTORY_REQUIRED');
  hold(request('contract'), 'EXPAND_PREFIX_MISMATCH');
  eligible(request('contract', 113), 'FORWARD_ELIGIBLE', first);
});
test('B02 direct verification requires all ordered entries, exact journal pins and candidate', async t => {
  const w = world(t);
  const { first, c, journal } = rollbackFixture();
  await step(w, 'fence');
  const request = qualificationRequest(w, first, journal);
  const { input } = request;
  for (const count of [114, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136]) {
    const partial = qualificationRequest(w, first, journal, { count }).input;
    hold(partial, 'VERIFY_LEDGER_INCOMPLETE');
  }
  for (const entries of [
    journal.entries.toReversed(),
    journal.entries.with(-1, { ...journal.entries.at(-1), hash: hex('0') }),
  ]) {
    const observation = { ...input.observation, ledger: { status: 'established', entries } };
    hold({ ...input, observation }, 'LEDGER_MISMATCH');
  }
  for (const key of ['journalSha256', 'registrySha256'])
    hold({ ...input, journal: { ...journal, [key]: hex('0') } }, 'MIGRATION_PINS_MISMATCH');
  const substitute = qualificationRequest(w, c, journal).input;
  hold({ ...input, material: substitute.material }, 'RECORD_EXPECTATION_MISMATCH');
  hold(resign(request, { priorHeadSha256: hex('0') }), 'STALE_HEAD');
});
test('B03 a committed contract retains B and verification waits for the complete ledger', async t => {
  const w = world(t);
  const { a, b, c, journal } = rollbackFixture();
  await step(w, 'fence');
  const contract = () =>
    qualificationRequest(w, b, journal, { action: 'contract', count: 113, current: a });
  const forward = contract();
  eligible(forward.input, 'FORWARD_ELIGIBLE', b);
  hold(resign(forward, { manifestSha256: hex('0') }), 'MANIFEST_MISMATCH');
  await step(w, 'contract', { fields: { target: target(b) } });
  const request = (release, count) => qualificationRequest(w, release, journal, { count }).input;
  hold(request(b, 114), 'VERIFY_LEDGER_INCOMPLETE');
  eligible(request(b, journal.entries.length), 'VERIFY_ELIGIBLE', b);
  hold(request(c, journal.entries.length), 'TARGET_MISMATCH');
  hold(contract().input, 'ACTION_NOT_ALLOWED');
  assert.deepEqual({ ...foldOf(w).contractedTarget }, target(b));
});
test('B04 recovered committed B blocks rollback, including after a later fence', async t => {
  const w = world(t);
  const releases = rollbackFixture();
  const { a, b, c, journal } = releases;
  await step(w, 'fence');
  await step(w, 'verify', { fields: { target: target(a) } });
  await step(w, 'fence');
  let ledgerCount = 113;
  const executor = () => {
    ledgerCount += 1;
    return Promise.resolve({ outcome: 'committed' });
  };
  await assert.rejects(
    step(w, 'contract', {
      fields: { target: target(b) },
      executor,
      ...crashAt('before-end'),
    }),
    { message: 'SIMULATED_CRASH' }
  );
  assert.equal(ledgerCount, 114);
  assert.equal(foldOf(w).pending, true);
  const result = await step(w, 'fence', {
    reconcile: () => Promise.resolve(ledgerCount === 114 ? 'verified-committed' : 'at-expand'),
  });
  assert.equal(result.outcome, 'committed');
  const assertRestoreBlocked = () => {
    const { input, authorization } = restore(w, releases, 'R2');
    hold(input, 'ACTION_NOT_ALLOWED');
    const folded = foldOf(w);
    assert.equal(folded.phase, 'contracted');
    assert.deepEqual({ ...folded.contractedTarget }, target(b));
    assert.throws(() => validateClaim(authorization, w.store, folded, input.entries), {
      message: 'ACTION_NOT_ALLOWED',
    });
  };
  assertRestoreBlocked();
  await step(w, 'fence');
  assertRestoreBlocked();
  await t.test(
    'B05 only B verifies and rollback needs committed verification and a fresh fence',
    async () => {
      const request = release => qualificationRequest(w, release, journal).input;
      hold(request(c), 'TARGET_MISMATCH');
      eligible(request(b), 'VERIFY_ELIGIBLE', b);
      assertRestoreBlocked();
      await step(w, 'verify', { fields: { target: target(b) } });
      assert.equal(foldOf(w).contractedTarget, null);
      hold(restore(w, releases, 'R2').input, 'ACTION_NOT_ALLOWED');
      await step(w, 'fence');
      const fresh = restore(w, releases, 'R2');
      fresh.input.observation.ledger.entries = journal.entries;
      restored(fresh, a, digest(b));
    }
  );
});
test('B06 exact R1, R2 and R3 results with independent history retained across fencing', async t => {
  const w = world(t);
  const releases = rollbackFixture();
  const { a, b } = releases;
  await step(w, 'fence');
  restored(restore(w, releases, 'R1'), a, digest(b));
  restored(restore(w, releases, 'R2'), a, digest(b));
  await step(w, 'fence');
  restored(restore(w, releases, 'R2'), a, digest(b));
  const { input: r2 } = restore(w, releases, 'R2');
  hold({ ...r2, history: { ...r2.history, predecessor: b } }, 'RESTORE_HISTORY_CONFLICT');
  const { input: r3 } = restore(w, releases, 'R3');
  restored({ input: r3 }, a);
  hold({ ...r3, history: { ...r3.history, failedPromotion: a } }, 'RESTORE_HISTORY_CONFLICT');
  const changed = releases.journal.entries.with(0, {
    ...releases.journal.entries[0],
    hash: hex('0'),
  });
  r3.observation.ledger.entries = changed.slice(0, 112);
  hold({ ...r3, journal: { ...releases.journal, entries: changed } }, 'REVERIFY_LEDGER_MISMATCH');
  r3.observation.ledger.entries = releases.journal.entries.slice(0, 113);
  hold(r3, 'REVERIFY_LEDGER_MISMATCH');
  hold({ ...r2, history: { ...r2.history, failedPromotion: null } }, 'HISTORY_REQUIRED');
});
test('B07 genuine authorization naming C refuses for both R1 and R2', async t => {
  const w = world(t);
  const releases = rollbackFixture();
  const { a, b, c } = releases;
  await step(w, 'fence');
  for (const mode of ['R1', 'R2']) {
    const valid = restore(w, releases, mode);
    hold(resign(valid, { viaDoorRecordSha256: digest(c) }), 'VIA_MISMATCH');
    restored(valid, a, digest(b));
  }
});

test('B08 independently re-signed target components and R3 signed null', async t => {
  const w = world(t);
  const releases = rollbackFixture();
  await step(w, 'fence');
  for (const mode of ['R1', 'R2', 'R3']) {
    const valid = restore(w, releases, mode);
    for (const [key, bad] of Object.entries(target(releases.c)))
      hold(
        resign(valid, { target: { ...valid.authorization.target, [key]: bad } }),
        'TARGET_MISMATCH'
      );
  }
  const r3 = restore(w, releases, 'R3');
  hold(resign(r3, {}, 'viaDoorRecordSha256'), 'ENVELOPE_SHAPE_INVALID');
  hold(resign(r3, { viaDoorRecordSha256: digest(releases.b) }), 'HISTORY_REQUIRED');
  hold(
    resign(restore(w, releases, 'R1'), { viaDoorRecordSha256: null }),
    'RESTORE_TARGET_MISMATCH'
  );
  Object.defineProperty(r3.input, 'compatibilityBytes', { get: assert.fail });
  restored(r3, releases.a);
});

test('B09 independently invalid compatibility, safeguards and revocations refuse', async t => {
  const w = world(t);
  const releases = rollbackFixture();
  const { a, b, journal } = releases;
  await step(w, 'fence');
  const valid = restore(w, releases, 'R2').input;
  const narrow = successorRelease(journal, a, 'B', doc => {
    doc.interval.maxCount -= 1;
    doc.interval.orderedHashes.pop();
    return encode(doc);
  });
  restored(restore(w, { ...releases, b: narrow }, 'R2'), a, digest(narrow));
  hold(
    { ...valid, compatibilityBytes: narrow.compatibilityBytes },
    'COMPATIBILITY_COMMITMENT_MISMATCH'
  );
  for (const [code, invalid] of invalidCompatibility(releases))
    hold(restore(w, { ...releases, b: invalid }, 'R2').input, code);
  const wrongPrior = successorRelease(journal, a, 'B', encode, {
    predecessorRecordSha256: hex('0'),
  });
  hold(restore(w, { ...releases, b: wrongPrior }, 'R2').input, 'PREDECESSOR_MISMATCH');
  for (const release of [a, b])
    hold(
      { ...valid, expected: { ...valid.expected, revokedSha256: [digest(release)] } },
      'MATERIAL_REVOKED'
    );
  hold({ ...valid, policy: {} }, 'POLICY_UNAVAILABLE');
  const missingReader = restore(w, releases, 'R2').input;
  delete missingReader.observation.safeguards.grants.reader;
  hold(missingReader, 'SAFEGUARDS_MISMATCH');
  const empty = restore(w, releases, 'R3').input;
  empty.policy.safeguards.serviceClosures = {};
  empty.observation.safeguards.serviceClosures = {};
  hold(empty, 'SAFEGUARDS_REQUIRED');
});

test('B10 pending state, failed reconciliation, stale evidence and evaluation without effects', async t => {
  const w = world(t);
  const { first, journal } = rollbackFixture();
  const request = () => qualificationRequest(w, first, journal);
  await step(w, 'fence');
  const fenced = request();
  const { input } = fenced;
  const entries = readEntries(w.store.journal);
  const spent = () =>
    readdirSync(w.store.spent, { encoding: 'utf8' }).toSorted((a, b) => a.localeCompare(b));
  const nonces = spent();
  let effects = 0;
  const withExecutor = {
    ...input,
    executor: () => {
      effects += 1;
    },
  };
  eligible(withExecutor, 'VERIFY_ELIGIBLE', first);
  assert.deepEqual(evaluate(withExecutor), evaluate(withExecutor));
  assert.deepEqual(readEntries(w.store.journal), entries);
  assert.deepEqual(spent(), nonces);
  assert.equal(effects, 0);
  hold(
    { ...input, observation: { ...input.observation, ledger: undefined } },
    'LEDGER_UNESTABLISHED'
  );
  hold(resign(fenced, { generation: fenced.authorization.generation + 1 }), 'STALE_GENERATION');
  hold(
    resign(fenced, {
      fenceId: 'stale',
      continuity: { ...fenced.authorization.continuity, fenceId: 'stale' },
    }),
    'FENCE_ID_MISMATCH'
  );
  await assert.rejects(step(w, 'contract', crashAt('after-begin')), { message: 'SIMULATED_CRASH' });
  hold(request().input, 'UNRESOLVED_PRIOR_OPERATION');
  await step(w, 'fence', { reconcile: () => Promise.reject(new Error('PROVIDER_DOWN')) });
  hold(request().input, 'UNRESOLVED_PRIOR_OPERATION');
});
