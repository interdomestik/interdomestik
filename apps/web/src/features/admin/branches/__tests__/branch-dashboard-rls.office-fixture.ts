import { forEachInOrder } from '@/lib/in-order';
import { agentClients, branches, claims, inArray, tenants, user } from '@interdomestik/database';
import { documents, leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

type OfficeFixtureWriter = Pick<PgDatabase<PgQueryResultHKT>, 'insert' | 'delete'>;

const fixtureRoles = [
  'admin',
  'tenant_admin',
  'super_admin',
  'branch_manager',
  'staff',
  'global_support',
  'auditor',
  'agent',
  'member',
] as const;

export type OfficeRole = (typeof fixtureRoles)[number];

function officeTenant(prefix: string, countryCode: 'MK' | 'XK', claimCount: number) {
  const tenantId = `${prefix}-${countryCode.toLowerCase()}`;
  return {
    tenantId,
    countryCode,
    claimCount,
    ownBranch: `${tenantId}-a`,
    siblingBranch: `${tenantId}-b`,
    peerAgent: `${tenantId}-peer-agent`,
    peerMember: `${tenantId}-peer-member`,
    inactiveMember: `${tenantId}-inactive-member`,
    siblingMember: `${tenantId}-sibling-member`,
  };
}

export type OfficeTenant = ReturnType<typeof officeTenant>;
export type AddPendingVerificationAttempts = (
  tenant: OfficeTenant,
  first: number,
  length: number
) => Promise<void>;

function officeActorId(tenant: OfficeTenant, role: OfficeRole) {
  return `${tenant.tenantId}-${role}`;
}

export function officeActorContext(
  tenant: OfficeTenant,
  role: OfficeRole,
  branchId = role === 'branch_manager' ? tenant.ownBranch : null
) {
  const { tenantId } = tenant;
  const id = officeActorId(tenant, role);
  return {
    id,
    role,
    branchId,
    session: { user: { id, role, tenantId, accessTenantId: tenantId, branchId, agentId: null } },
  };
}

export type OfficeActorFactory = (
  ...args: Parameters<typeof officeActorContext>
) => ReturnType<typeof officeActorContext> & { authority: TenantAuthority };

function fixtureUser(tenant: OfficeTenant, id: string, role: OfficeRole, branchId: string) {
  return {
    id,
    tenantId: tenant.tenantId,
    role,
    branchId,
    name: id,
    email: `${id}@example.test`,
    emailVerified: true,
    memberNumber: role === 'member' ? id : null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

async function seedOfficeTenant(writer: OfficeFixtureWriter, tenant: OfficeTenant) {
  const { tenantId, countryCode, ownBranch, siblingBranch, peerAgent, peerMember, inactiveMember } =
    tenant;
  await writer
    .insert(tenants)
    .values({ id: tenantId, name: tenantId, legalName: tenantId, countryCode });
  await writer
    .insert(branches)
    .values([ownBranch, siblingBranch].map(id => ({ id, tenantId, name: id, code: id, slug: id })));
  await writer
    .insert(user)
    .values([
      ...fixtureRoles.map(role =>
        fixtureUser(tenant, officeActorId(tenant, role), role, ownBranch)
      ),
      fixtureUser(tenant, peerAgent, 'agent', ownBranch),
      fixtureUser(tenant, peerMember, 'member', ownBranch),
      fixtureUser(tenant, inactiveMember, 'member', ownBranch),
      fixtureUser(tenant, tenant.siblingMember, 'member', siblingBranch),
    ]);
  const agent = officeActorId(tenant, 'agent');
  const member = officeActorId(tenant, 'member');
  await writer.insert(agentClients).values([
    { id: `${agent}-own`, tenantId, agentId: agent, memberId: member, status: 'active' },
    {
      id: `${agent}-prior`,
      tenantId,
      agentId: agent,
      memberId: inactiveMember,
      status: 'inactive',
    },
    {
      id: `${peerAgent}-own`,
      tenantId,
      agentId: peerAgent,
      memberId: peerMember,
      status: 'active',
    },
  ]);
  await writer.insert(claims).values(
    Array.from({ length: tenant.claimCount + 1 }, (_, index) => {
      const own = index < tenant.claimCount;
      return {
        id: `${tenantId}-claim-${index}`,
        title: 'Office access proof',
        companyName: 'Synthetic office fixture',
        category: 'property',
        tenantId,
        branchId: own ? ownBranch : siblingBranch,
        userId: own ? member : tenant.siblingMember,
        agentId: own ? agent : null,
        caseLifecycleState: 'submitted' as const,
        recoveryLifecycleState: 'not_started' as const,
        // Two different ages put the later-inserted case first. The older sibling is out of the branch's scope and the oldest of the tenant.
        createdAt: new Date(Date.now() - (40 + index) * 86_400_000),
        updatedAt: new Date(),
      };
    })
  );
  await seedVerificationQueue(writer, tenant, agent);
}

async function seedVerificationQueue(
  writer: OfficeFixtureWriter,
  tenant: OfficeTenant,
  agentId: string
) {
  const { tenantId, ownBranch, claimCount } = tenant;
  const openAttempts = [
    { method: 'cash', status: 'pending' },
    { method: 'cash', status: 'needs_info' },
  ] as const;
  const attempts = [
    ...openAttempts.slice(0, claimCount),
    { method: 'card', status: 'pending' },
    { method: 'cash', status: 'rejected' },
  ] as const;
  const leadIds = attempts.map((_, i) => `${tenantId}-verification-lead-${i}`);
  const consentCapturedAt = new Date();
  await writer.insert(memberLeads).values(
    leadIds.map<typeof memberLeads.$inferInsert>(id => ({
      id,
      tenantId,
      branchId: ownBranch,
      agentId,
      firstName: 'Synthetic',
      lastName: 'Lead',
      email: `${id}@example.test`,
      phone: '000000000',
      status: 'payment_pending',
      consentNoticeVersion: 'office-fixture-notice-v1',
      consentCapturedAt,
      consentCapturedBy: agentId,
      captureChannel: 'agent_assisted',
    }))
  );
  await writer.insert(leadPaymentAttempts).values(
    attempts.map(({ method, status }, i) => ({
      id: `${leadIds[i]}-attempt`,
      tenantId,
      leadId: leadIds[i]!,
      method,
      status,
      amount: 1000,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    }))
  );
  await writer.insert(documents).values(
    ['first', 'second'].map((proof, index) => {
      const entityId = `${leadIds[0]}-attempt`;
      return {
        id: `${entityId}-${proof}`,
        tenantId,
        entityType: 'payment_attempt' as const,
        entityId,
        fileName: `${proof}.pdf`,
        mimeType: 'application/pdf',
        fileSize: 1,
        storagePath: `${tenantId}/proofs/${proof}.pdf`,
        uploadedBy: agentId,
        uploadedAt: new Date(Date.UTC(2026, 0, 1 + index)),
      };
    })
  );
}

export async function withOfficeTenants(
  writer: OfficeFixtureWriter,
  token: string,
  verify: (
    fixtures: readonly [OfficeTenant, OfficeTenant],
    inactiveTenant: string,
    addPendingAttempts: AddPendingVerificationAttempts
  ) => Promise<void>
) {
  const fixtures = [
    officeTenant(`office-deny-${token}`, 'XK', 1),
    officeTenant(`office-deny-${token}`, 'MK', 2),
  ] as const;
  const tenantIds = fixtures.map(tenant => tenant.tenantId);
  const inactiveTenant = `office-deny-${token}-inactive`;
  try {
    await forEachInOrder(fixtures, tenant => seedOfficeTenant(writer, tenant));
    await writer.insert(tenants).values({
      id: inactiveTenant,
      name: inactiveTenant,
      legalName: inactiveTenant,
      countryCode: 'MK',
      isActive: false,
    });
    await verify(fixtures, inactiveTenant, async ({ tenantId }, first, length) => {
      await writer.insert(leadPaymentAttempts).values(
        Array.from({ length }, (_, index) => ({
          id: `${tenantId}-overflow-attempt-${first + index}`,
          tenantId,
          leadId: `${tenantId}-verification-lead-0`,
          method: 'cash' as const,
          status: 'pending' as const,
          amount: 1000,
        }))
      );
    });
  } finally {
    await writer.delete(documents).where(inArray(documents.tenantId, tenantIds));
    await writer
      .delete(leadPaymentAttempts)
      .where(inArray(leadPaymentAttempts.tenantId, tenantIds));
    await writer.delete(memberLeads).where(inArray(memberLeads.tenantId, tenantIds));
    await writer.delete(claims).where(inArray(claims.tenantId, tenantIds));
    await writer.delete(agentClients).where(inArray(agentClients.tenantId, tenantIds));
    await writer.delete(user).where(
      inArray(
        user.id,
        fixtures.flatMap(tenant => [
          ...fixtureRoles.map(role => officeActorId(tenant, role)),
          tenant.peerMember,
          tenant.inactiveMember,
          tenant.siblingMember,
          tenant.peerAgent,
        ])
      )
    );
    await writer.delete(branches).where(inArray(branches.tenantId, tenantIds));
    await writer.delete(tenants).where(inArray(tenants.id, [...tenantIds, inactiveTenant]));
  }
}
