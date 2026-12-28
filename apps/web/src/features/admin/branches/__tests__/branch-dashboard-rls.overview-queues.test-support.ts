import { getAdminClaimsV2 } from '@/features/admin/claims/server/getAdminClaimsV2';
import {
  getAdminOverviewData,
  type AdminOverviewReadModel,
} from '@/features/admin/overview/server/get-admin-overview-data';
import { getVerificationRequests } from '@/features/admin/verification/server/queries/get-requests';
import { getVerificationRequestDetails } from '@/features/admin/verification/server/queries/get-details';
import { documents } from '@interdomestik/database/schema';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type {
  AddPendingVerificationAttempts,
  OfficeActorFactory,
  OfficeTenant,
} from './branch-dashboard-rls.office-fixture';

type OfficeActor = ReturnType<OfficeActorFactory>;

export async function assertOfficeRestrictedRole(
  runtimeUrl: URL,
  home: OfficeTenant,
  actor: OfficeActor
) {
  const [posture] = await withTenantAuthority(actor.authority, tx =>
    tx.execute(sql`
      select current_user as role,
             current_user = session_user as login,
             rolbypassrls as bypass,
             rolsuper as superuser,
             current_setting('row_security') as row_security,
             current_setting('app.current_access_tenant_id') as access_tenant,
             exists (
               select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public'
                 and c.relname in ('user', 'branches', 'claim', 'agent_clients',
                                   'member_leads', 'lead_payment_attempts', 'documents')
                 and pg_has_role(c.relowner, 'MEMBER')
             ) as owner_member
      from pg_roles where rolname = current_user
    `)
  );
  expect(posture).toEqual({
    role: runtimeUrl.username,
    login: true,
    bypass: false,
    superuser: false,
    row_security: 'on',
    access_tenant: home.tenantId,
    owner_member: false,
  });
}

export async function assertOverviewQueueCounts(
  home: OfficeTenant,
  actor: OfficeActor,
  overview: AdminOverviewReadModel
) {
  const { tenantId } = home;
  const { queueCounts: counts, oldestUnassignedClaim, verificationPreview } = overview;
  const { authority, id: userId, role, branchId } = actor;
  const claimsList = await getAdminClaimsV2(
    { tenantId, userId, role, branchId },
    { status: 'active', assigned: 'unassigned' }
  );
  const verificationList = await getVerificationRequests(
    { authority, tenantId, userRole: role, scope: { branchId } },
    { view: 'queue' }
  );

  if (home.countryCode === 'MK') {
    const proofs = await withTenantAuthority(authority, tx =>
      tx
        .select({ id: documents.id })
        .from(documents)
        .where(
          and(
            eq(documents.tenantId, tenantId),
            eq(documents.entityType, 'payment_attempt'),
            eq(documents.entityId, `${tenantId}-verification-lead-0-attempt`),
            isNull(documents.deletedAt)
          )
        )
    );
    expect(proofs).toHaveLength(2);
  }
  expect(oldestUnassignedClaim).toEqual({
    id: `${tenantId}-claim-${home.claimCount}`,
    title: 'Office access proof',
  });
  expect(verificationPreview).toEqual(
    Array.from({ length: home.claimCount }, (_, index) => ({
      id: `${tenantId}-verification-lead-${index}-attempt`,
      firstName: 'Synthetic',
      lastName: 'Lead',
      amount: 1000,
      currency: 'EUR',
      status: index === 0 ? 'pending' : 'needs_info',
    }))
  );
  expect(counts).toEqual({
    unassignedClaims: home.claimCount + 1,
    paymentVerification: home.claimCount,
  });
  expect(claimsList).toMatchObject({
    kind: 'ok',
    pagination: { totalCount: counts.unassignedClaims },
  });
  const attemptIds = new Set(verificationList.map(({ id }) => id));
  expect(verificationList).toHaveLength(attemptIds.size);
  expect(attemptIds.size).toBe(counts.paymentVerification);
  expect(attemptIds).toEqual(
    new Set(
      Array.from(
        { length: home.claimCount },
        (_, index) => `${tenantId}-verification-lead-${index}-attempt`
      )
    )
  );
}

export async function assertOverviewVerificationLimit(
  home: OfficeTenant,
  actor: OfficeActor,
  addPendingAttempts: AddPendingVerificationAttempts
) {
  const { authority, role, branchId } = actor;
  const context = { authority, tenantId: home.tenantId, userRole: role, scope: { branchId } };
  const oldestId = `${home.tenantId}-verification-lead-0-attempt`;
  const orderedProofIds = [`${oldestId}-second`, `${oldestId}-first`];

  await addPendingAttempts(home, 0, 100 - home.claimCount);
  expect((await getAdminOverviewData(authority)).queueCounts.paymentVerification).toBe(100);
  const exactQueue = await getVerificationRequests(context, { view: 'queue' });
  expect(exactQueue[0]).toMatchObject({ id: oldestId, documentId: orderedProofIds[0] });
  expect(new Set(exactQueue.map(({ id }) => id)).size).toBe(100);
  expect(exactQueue.every(({ status }) => status === 'pending')).toBe(true);
  const details = await getVerificationRequestDetails(context, oldestId);
  expect(details?.documents.map(({ id }) => id)).toEqual(orderedProofIds);

  await addPendingAttempts(home, 100 - home.claimCount, 1);
  const overview = await getAdminOverviewData(authority);
  expect(overview.queueCounts.paymentVerification).toBe('100+');
  expect(overview.verificationPreview).toHaveLength(3);
  expect(overview.verificationPreview.every(({ id }) => id.startsWith(`${home.tenantId}-`))).toBe(
    true
  );
  const verificationList = await getVerificationRequests(context, { view: 'queue' });
  expect(verificationList).toHaveLength(100);
  expect(new Set(verificationList.map(({ id }) => id)).size).toBe(100);
  expect(verificationList.every(({ id }) => id.startsWith(`${home.tenantId}-`))).toBe(true);
}
