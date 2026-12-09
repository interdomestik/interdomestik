import { and, asc, eq, inArray } from 'drizzle-orm';

import { claimLifecycleFieldsForStatus } from '../src/claim-lifecycle';
import {
  agentClients,
  auditLog,
  claims,
  notifications,
  officeAgentContactRequests as requests,
  user,
} from '../src/schema';
import type { TenantAuthority } from '../src/tenant-authority';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  type S8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

export type CreateActors = {
  staff: string;
  manager: string;
  agent: string;
  otherAgent: string;
  office: string;
  otherOffice: string;
  attribution: string;
};

export function getCreateReceipts(adminDb: S8RestrictedSession['adminDb'], actors: CreateActors) {
  const creatorIds = [actors.staff, actors.manager];
  return Promise.all([
    adminDb
      .select({ id: requests.id })
      .from(requests)
      .where(
        and(eq(requests.tenantId, KS_TENANT_ID), inArray(requests.requestedByUserId, creatorIds))
      )
      .orderBy(asc(requests.id)),
    adminDb
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenantId, KS_TENANT_ID),
          inArray(auditLog.actorId, creatorIds),
          eq(auditLog.entityType, 'office_agent_contact_request')
        )
      )
      .orderBy(asc(auditLog.id)),
    adminDb
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.tenantId, KS_TENANT_ID),
          eq(notifications.userId, actors.agent),
          eq(notifications.type, 'office_agent_contact_requested')
        )
      )
      .orderBy(asc(notifications.id)),
  ]);
}

async function clearCreates(adminDb: S8RestrictedSession['adminDb'], requestIds: string[]) {
  if (!requestIds.length) return;
  const removal = inArray(requests.id, requestIds);
  const notices = await adminDb
    .select({ id: requests.agentNoticeId })
    .from(requests)
    .where(removal);
  if (notices.length) {
    await adminDb.delete(notifications).where(
      inArray(
        notifications.id,
        notices.map(notice => notice.id)
      )
    );
  }
  await adminDb
    .delete(auditLog)
    .where(
      and(
        eq(auditLog.entityType, 'office_agent_contact_request'),
        inArray(auditLog.entityId, requestIds)
      )
    );
  await adminDb.delete(requests).where(removal);
}

export async function withSecondMemberCase(
  { adminDb, fixture }: S8RestrictedSession,
  actors: CreateActors,
  run: (caseId: string) => Promise<void>
) {
  const memberId = fixture.newId('contact_second_member');
  const caseId = fixture.newId('contact_second_case');
  const attribution = fixture.newId('contact_second_attribution');
  try {
    await adminDb.insert(user).values({
      id: memberId,
      tenantId: KS_TENANT_ID,
      name: 'Synthetic second member',
      email: `${memberId}@example.test`,
      emailVerified: true,
      role: 'member',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await adminDb.insert(claims).values({
      id: caseId,
      tenantId: KS_TENANT_ID,
      userId: memberId,
      branchId: actors.office,
      staffId: actors.staff,
      title: 'Synthetic second case',
      description: 'Different member for a contact replay test',
      category: 'property',
      companyName: 'Synthetic company',
      ...claimLifecycleFieldsForStatus('submitted'),
      origin: 'portal',
    });
    await adminDb.insert(agentClients).values({
      id: attribution,
      tenantId: KS_TENANT_ID,
      agentId: actors.agent,
      memberId,
    });
    await run(caseId);
  } finally {
    const created = await adminDb
      .select({ id: requests.id })
      .from(requests)
      .where(eq(requests.memberId, memberId));
    await clearCreates(
      adminDb,
      created.map(row => row.id)
    );
    await adminDb.delete(agentClients).where(eq(agentClients.id, attribution));
    await adminDb.delete(claims).where(eq(claims.id, caseId));
    await adminDb.delete(user).where(eq(user.id, memberId));
  }
}

export async function withOtherOfficeCase(
  { adminDb, fixture }: S8RestrictedSession,
  actors: CreateActors,
  run: (caseId: string, authority: TenantAuthority) => Promise<void>
) {
  const caseId = fixture.delegatedClaimId;
  try {
    await adminDb
      .update(user)
      .set({ branchId: actors.otherOffice })
      .where(eq(user.id, actors.staff));
    await adminDb
      .update(claims)
      .set({
        accessTenantId: null,
        branchId: actors.otherOffice,
        staffId: actors.staff,
        caseLifecycleState: 'submitted',
      })
      .where(eq(claims.id, caseId));
    await run(
      caseId,
      mintTestTenantAuthority(KS_TENANT_ID, {
        userId: actors.staff,
        role: 'staff',
        branchId: actors.otherOffice,
        purpose: 'session',
      })
    );
  } finally {
    await adminDb.update(user).set({ branchId: actors.office }).where(eq(user.id, actors.staff));
    await adminDb
      .update(claims)
      .set({
        accessTenantId: MK_TENANT_ID,
        branchId: null,
        staffId: null,
        caseLifecycleState: 'draft',
      })
      .where(eq(claims.id, caseId));
  }
}

export async function withCreateCleanup(
  adminDb: S8RestrictedSession['adminDb'],
  actors: CreateActors,
  run: () => Promise<void>
) {
  const [before] = await getCreateReceipts(adminDb, actors);
  try {
    await run();
  } finally {
    const [after] = await getCreateReceipts(adminDb, actors);
    const old = new Set(before.map(row => row.id));
    await clearCreates(
      adminDb,
      after.filter(row => !old.has(row.id)).map(row => row.id)
    );
  }
}
