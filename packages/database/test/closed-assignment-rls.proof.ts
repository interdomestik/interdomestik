import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { eq } from 'drizzle-orm';

import { claims } from '../src/schema';
import {
  caseWrites,
  newBranchClaim,
  runAssignment,
  staffActor,
  type BranchOffice,
  type CaseCommands,
} from './staff-case-change-rls.test-support';
import { KS_TENANT_ID } from './s8-claim-restricted-rls.fixture';
import {
  waitForClaimLock,
  whileClaimWriterHoldsLock,
  type StatusFixture,
} from './wp11-claim-status-rls.fixture';

const REFUSED = { ok: false, refusal: 'terminal' };

function actors(fixture: StatusFixture, commands: CaseCommands, branchId: string | null) {
  const admin = commands.mintTestTenantAuthority(KS_TENANT_ID, {
    userId: fixture.adminId,
    role: 'tenant_admin',
  });
  return {
    staff: staffActor(commands, fixture.staffId, KS_TENANT_ID, branchId),
    peer: staffActor(commands, fixture.peerStaffId, KS_TENANT_ID, branchId),
    admin: { authority: admin },
  };
}

/** A closed case keeps its assignment for every role, and the refusal writes nothing. */
export async function proveClosedAssignment(
  suite: TestContext,
  fixture: StatusFixture,
  commands: CaseCommands,
  office: BranchOffice
) {
  await proveClosedStatus(suite, fixture, commands, office, 'resolved');
  await proveClosedStatus(suite, fixture, commands, office, 'rejected');
}

async function proveClosedStatus(
  suite: TestContext,
  fixture: StatusFixture,
  commands: CaseCommands,
  office: BranchOffice,
  status: 'resolved' | 'rejected'
) {
  const { staff, peer, admin } = actors(fixture, commands, office.branchId);
  const { staffId, peerStaffId } = fixture;

  await suite.test(`assignment: a ${status} case is refused for staff and admin`, async () => {
    const owned = await newBranchClaim(fixture, office, status, staffId);
    const free = await newBranchClaim(fixture, office, status, null);
    const before = [await caseWrites(fixture, owned), await caseWrites(fixture, free)];
    const refuses = async (
      label: string,
      actor: Parameters<typeof runAssignment>[1],
      claimId: string,
      target: string | null
    ) => assert.deepEqual(await runAssignment(commands, actor, claimId, target), REFUSED, label);

    await refuses('the assignee hands over', staff, owned, peerStaffId);
    await refuses('the assignee keeps', staff, owned, staffId);
    await refuses('the assignee unassigns', staff, owned, null);
    await refuses('staff takes over', peer, free, peerStaffId);
    await refuses('staff assigns a colleague', peer, free, staffId);
    await refuses('the admin reassigns', admin, owned, peerStaffId);
    await refuses('the admin unassigns', admin, owned, null);
    await refuses('the admin assigns', admin, free, staffId);
    // The scope still answers first: a colleague's closed case is not found, not closed.
    assert.deepEqual(await runAssignment(commands, peer, owned, peerStaffId), {
      ok: false,
      refusal: 'not_found',
    });
    assert.deepEqual([await caseWrites(fixture, owned), await caseWrites(fixture, free)], before);
  });

  await suite.test(`assignment: a staff note on an unassigned ${status} case`, async () => {
    const claimId = await newBranchClaim(fixture, office, status, null);
    const result = await commands.changeClaimStatus(
      staff.authority,
      { claimId, toStatus: status, isPublicNote: false, note: 'Synthetic archive note' },
      { hostId: null }
    );
    assert.ok(result.ok && !result.changed);
    const writes = await caseWrites(fixture, claimId);
    assert.equal(writes.claim?.staffId, null);
    assert.deepEqual(writes.audits, ['claim.status_note_added']);
  });
}

/**
 * The real close and the real assignment, each on its own restricted connection, queued in a known
 * order behind the owner connection that holds the claim row. The first in the queue commits first.
 */
export async function proveClosedAssignmentRace(
  suite: TestContext,
  fixture: StatusFixture,
  commands: CaseCommands
) {
  const { staff, admin } = actors(fixture, commands, null);
  const close = (claimId: string) =>
    commands.changeClaimStatus(
      admin.authority,
      { claimId, toStatus: 'rejected', declineReasonCode: 'conflict_or_integrity_concern' },
      { hostId: null }
    );
  const handOver = (claimId: string) =>
    runAssignment(commands, staff, claimId, fixture.peerStaffId);

  async function race<A, B>(
    claimId: string,
    signal: AbortSignal,
    first: () => Promise<A>,
    second: () => Promise<B>
  ): Promise<[A, B]> {
    let later: Promise<B> | undefined;
    try {
      const earlier = await whileClaimWriterHoldsLock(
        fixture,
        signal,
        tx =>
          tx
            .select({ id: claims.id })
            .from(claims)
            .where(eq(claims.id, claimId))
            .for('no key update'),
        first,
        async (firstPid, tx) => {
          later = second();
          await waitForClaimLock(tx, firstPid, signal, later, 'The second command did not wait');
        }
      );
      assert.ok(later);
      return [earlier, await later];
    } finally {
      if (later) await Promise.allSettled([later]);
    }
  }

  await suite.test('an assignment that waits for a close is refused', async subtest => {
    const claimId = await fixture.newClaim('submitted', fixture.staffId);
    const [closed, assigned] = await race(
      claimId,
      subtest.signal,
      () => close(claimId),
      () => handOver(claimId)
    );
    assert.ok(closed.ok && closed.changed);
    assert.deepEqual(assigned, REFUSED);
    const writes = await caseWrites(fixture, claimId);
    assert.equal(writes.claim?.staffId, fixture.staffId);
    assert.equal(writes.claim?.caseLifecycleState, 'rejected');
    assert.deepEqual(writes.audits, ['claim.status_changed']);
  });

  await suite.test('a close that waits for an assignment follows it', async subtest => {
    const claimId = await fixture.newClaim('submitted', fixture.staffId);
    const [assigned, closed] = await race(
      claimId,
      subtest.signal,
      () => handOver(claimId),
      () => close(claimId)
    );
    assert.deepEqual(assigned, { ok: true, refusal: null });
    assert.ok(closed.ok && closed.changed);
    const writes = await caseWrites(fixture, claimId);
    assert.equal(writes.claim?.staffId, fixture.peerStaffId);
    assert.equal(writes.claim?.caseLifecycleState, 'rejected');
    assert.deepEqual(writes.audits, ['claim.assigned', 'claim.status_changed']);
  });
}
