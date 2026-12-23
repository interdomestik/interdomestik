import assert from 'node:assert/strict';

import {
  assertCounts,
  assertOneEffect,
  once,
  queuesDirectly,
  type LockWait,
  type OfficeEffects,
} from './office-wait-assertions.fixture';

/** What `waitForLockWaiters` counts: every backend reachable from the holder. */
function descendants(waits: readonly LockWait[], holder: number) {
  const reached = new Set([holder]);
  for (let size = 0; size !== reached.size;) {
    size = reached.size;
    for (const wait of waits)
      if (wait.blockers.some(pid => reached.has(pid))) reached.add(wait.pid);
  }
  return reached.size - 1;
}

const none = Object.fromEntries(Object.keys(once).map(effect => [effect, 0]));

/** Approval with one write left out: each is refused, and the counts alone miss the last ones. */
function proveApprovalAssertions() {
  const approve = {
    operation: 'approve_and_fulfill',
    revision: 2,
    state: 'registered',
    decision: 'approved',
    added: { journal: 1, fences: 1, approvals: 1, periods: 1 },
  };
  const pending = { id: 'row', fulfillment_state: 'pending', member_user_id: null };
  const before: OfficeEffects = {
    registration: { state: 'proof_verified', revision: 2, row_id: 'row' },
    receipts: [],
    audits: [],
    lists: [{ decision: null }],
    rows: [{ ...pending, period_origin_ref: null }],
    journal: [],
    coverage: [],
    fences: 0,
    approvals: 0,
    periods: 0,
    fulfillment: none,
  };
  const registration = {
    state: 'registered',
    revision: 3,
    row_id: 'row',
    member_user_id: 'member',
    period_id: 'one',
  };
  const row = {
    id: 'row',
    fulfillment_state: 'fulfilled',
    member_user_id: 'member',
    period_origin_ref: 'period:one',
  };
  const applied: OfficeEffects = {
    registration,
    receipts: [{ operation: 'approve_and_fulfill' }],
    audits: [
      {
        action: 'office_registration.approve_and_fulfill',
        metadata: { state: 'registered', revision: 3 },
      },
    ],
    lists: [{ decision: 'approved' }],
    rows: [row],
    journal: [{ event_kind: 'approved' }],
    coverage: [{ id: 'one', member_user_id: 'member' }],
    fences: 1,
    approvals: 1,
    periods: 1,
    fulfillment: once,
  };
  assertOneEffect(before, applied, approve);
  const without = (effect: keyof typeof once) => ({ fulfillment: { ...once, [effect]: 0 } });
  const omitted: Partial<OfficeEffects>[] = [
    { registration: before.registration },
    { receipts: [] },
    { audits: [] },
    { lists: before.lists },
    { journal: [] },
    { approvals: 0 },
    { fences: 0 },
    { periods: 0 },
  ];
  for (const wrong of omitted)
    assert.throws(
      () => assertOneEffect(before, { ...applied, ...wrong }, approve),
      assert.AssertionError
    );
  // The first state is the omitted fulfillment update: K1 bound the member, the row stays pending.
  const missedByCounts: Partial<OfficeEffects>[] = [
    { rows: [{ ...pending, member_user_id: 'member', period_origin_ref: null }] },
    { rows: [{ ...row, period_origin_ref: 'period:other' }] },
    { rows: [{ ...row, member_user_id: 'other' }] },
    { rows: [{ ...row, id: 'other' }] },
    { rows: [row], coverage: [] },
    { registration: { ...registration, period_id: 'other' } },
    { journal: [{ event_kind: 'revoked' }] },
    without('consumed'),
    without('profiles'),
    without('bound'),
  ];
  for (const wrong of missedByCounts) {
    const committed = { ...applied, ...wrong };
    assertCounts(before, committed, approve);
    if (!wrong.fulfillment) assert.deepEqual(committed.fulfillment, once);
    assert.throws(() => assertOneEffect(before, committed, approve), assert.AssertionError);
  }

  // No other command may fulfill the row.
  const verify = {
    operation: 'verify_proof',
    revision: 2,
    state: 'proof_verified',
    decision: null,
    added: {},
  };
  const verified: OfficeEffects = {
    ...before,
    registration: { ...before.registration, revision: 3 },
    receipts: [{ operation: 'verify_proof' }],
    audits: [
      {
        action: 'office_registration.verify_proof',
        metadata: { state: 'proof_verified', revision: 3 },
      },
    ],
  };
  assertOneEffect(before, verified, verify);
  const early = { ...verified, rows: [row] };
  assertCounts(before, early, verify);
  assert.throws(() => assertOneEffect(before, early, verify), assert.AssertionError);
}

/** In-memory controls: each bad state passes the former assertion and fails the present one. */
export function proveWaitAssertions() {
  proveApprovalAssertions();
  const suspend = {
    operation: 'suspend',
    revision: 3,
    state: 'suspended',
    decision: 'approved',
    added: { journal: 1 },
  };
  const audit = {
    action: 'office_registration.suspend',
    metadata: { state: 'suspended', revision: 4 },
  };
  const before: OfficeEffects = {
    registration: { state: 'registered', revision: 3 },
    receipts: [],
    audits: [],
    lists: [{ decision: 'approved' }],
    rows: [{ fulfillment_state: 'fulfilled', period_origin_ref: 'period:one' }],
    journal: [{ event_kind: 'approved' }],
    coverage: [{ id: 'one' }],
    fences: 1,
    approvals: 1,
    periods: 1,
    fulfillment: once,
  };
  const receipt = { operation: 'suspend' };
  const suspended: OfficeEffects = {
    ...before,
    registration: { state: 'suspended', revision: 4 },
    receipts: [receipt],
    audits: [audit],
    journal: [{ event_kind: 'approved' }, { event_kind: 'revoked' }],
    fulfillment: { ...once, journal: 2 },
  };
  assertOneEffect(before, suspended, suspend);
  for (const wrong of [
    { audits: [audit, audit] },
    { audits: [] },
    { receipts: [receipt, receipt] },
    { journal: [...suspended.journal, { event_kind: 'revoked' }] },
    { journal: before.journal },
    { rows: [{ fulfillment_state: 'pending', period_origin_ref: null }] },
    { periods: 2 },
    { registration: { state: 'suspended', revision: 5 } },
    { registration: before.registration },
  ]) {
    const committed = { ...suspended, ...wrong };
    const replayed = structuredClone(committed);
    assert.deepEqual(replayed, committed, 'an unchanged replay hid the wrong first effect');
    assert.throws(() => assertOneEffect(before, committed, suspend), assert.AssertionError);
  }

  const order = { holder: 1, first: 'office', second: 'k1' };
  const office = { pid: 2, login: 'office', blockers: [1] };
  const queued = [office, { pid: 3, login: 'k1', blockers: [2] }];
  const independent = [office, { pid: 3, login: 'k1', blockers: [1] }];
  assert.deepEqual([descendants(queued, 1), descendants(independent, 1)], [2, 2]);
  assert.equal(queuesDirectly(queued, order), true);
  for (const waits of [
    independent,
    [office],
    [office, { pid: 3, login: 'k1', blockers: [2, 1] }],
    [office, { pid: 4, login: 'other', blockers: [1] }, { pid: 3, login: 'k1', blockers: [4] }],
  ])
    assert.equal(queuesDirectly(waits, order), false);
}
