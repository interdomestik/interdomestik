import assert from 'node:assert/strict';

import { and, eq, sql } from 'drizzle-orm';

import { claims, notifications } from '../src/schema';
import type { TenantAuthority } from '../src/tenant-authority';
import { raceAgainstHeldWrite } from './activity-access-rls.support';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  type S8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

export async function verifySubmittedCaseWitness(
  { adminDb, fixture }: S8RestrictedSession,
  officeAuthority: TenantAuthority,
  staff: { id: string; peerId: string; branchId: string },
  terminalRequestId: string
) {
  const { listOfficeAgentContactRequests } =
    await import('../../domain-claims/src/office-agent-contact');
  const read = (caseId: string) => listOfficeAgentContactRequests(officeAuthority, { caseId });
  // A second eligible case is deliberate: the row policy alone still allows the terminal note.
  const otherCaseId = fixture.delegatedClaimId;
  try {
    await adminDb
      .update(claims)
      .set({
        accessTenantId: null,
        branchId: staff.branchId,
        staffId: staff.id,
        caseLifecycleState: 'submitted',
      })
      .where(eq(claims.id, otherCaseId));
    const original = await read(fixture.ks.claimId);
    assert.ok(
      original.success &&
        original.data.requests.some(row => row.id === terminalRequestId && row.note)
    );

    const result = await raceAgainstHeldWrite({
      adminDb,
      probe: officeAuthority,
      hold: tx =>
        tx.update(claims).set({ staffId: staff.peerId }).where(eq(claims.id, fixture.ks.claimId)),
      act: () => read(fixture.ks.claimId),
    });
    assert.deepEqual(result, { success: false, error: 'not_found' });

    const eligible = await read(otherCaseId);
    assert.ok(
      eligible.success &&
        eligible.data.requests.some(row => row.id === terminalRequestId && row.note)
    );
  } finally {
    await adminDb
      .update(claims)
      .set({ staffId: staff.id })
      .where(eq(claims.id, fixture.ks.claimId));
    await adminDb
      .update(claims)
      .set({
        accessTenantId: MK_TENANT_ID,
        branchId: null,
        staffId: null,
        caseLifecycleState: 'draft',
      })
      .where(eq(claims.id, otherCaseId));
  }
}

export async function verifyInboxWithoutContactRls(
  { adminDb, fixture }: S8RestrictedSession,
  options: { authority: TenantAuthority; actorId: string; linkedNoticeId: string }
) {
  const [{ contactRequestInboxCondition }, { readInboxOwner }] = await Promise.all([
    import('../../domain-communications/src/notifications/contact-audience'),
    import('../../domain-communications/src/notifications/inbox-owner'),
  ]);
  const { authority, actorId, linkedNoticeId } = options;
  const ordinaryNoticeId = fixture.newId('contact_ordinary_notice');
  await adminDb.transaction(async tx => {
    const [policy] = await tx.execute<{ active: boolean }>(sql`
      select pg_catalog.row_security_active('public.office_agent_contact_requests'::pg_catalog.regclass) as active
    `);
    assert.equal(policy?.active, false, 'the fixture connection can bypass the request row policy');
    await tx.insert(notifications).values({
      id: ordinaryNoticeId,
      tenantId: KS_TENANT_ID,
      userId: actorId,
      type: 'system',
      title: 'Synthetic system notice',
      content: 'Synthetic control',
    });

    const audience = contactRequestInboxCondition(
      tx,
      readInboxOwner({ user: { id: actorId } }, authority)
    );
    const owned = and(eq(notifications.tenantId, KS_TENANT_ID), eq(notifications.userId, actorId));
    try {
      const listed = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(owned, audience));
      assert.ok(listed.some(row => row.id === ordinaryNoticeId));
      assert.ok(!listed.some(row => row.id === linkedNoticeId));

      const acknowledged = await tx
        .update(notifications)
        .set({ isRead: true })
        .where(and(owned, eq(notifications.id, linkedNoticeId), audience))
        .returning({ id: notifications.id });
      assert.deepEqual(acknowledged, []);

      const marked = await tx
        .update(notifications)
        .set({ isRead: true })
        .where(and(owned, eq(notifications.isRead, false), audience))
        .returning({ id: notifications.id });
      assert.ok(marked.some(row => row.id === ordinaryNoticeId));
      assert.ok(!marked.some(row => row.id === linkedNoticeId));
      const [unchanged] = await tx
        .select({ isRead: notifications.isRead })
        .from(notifications)
        .where(eq(notifications.id, linkedNoticeId));
      assert.equal(unchanged?.isRead, false);
    } finally {
      await tx.delete(notifications).where(eq(notifications.id, ordinaryNoticeId));
    }
  });
}
