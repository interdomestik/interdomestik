import { forEachInOrder } from '@/lib/in-order';
import { agentClients, branches, claims, inArray, tenants, user } from '@interdomestik/database';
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
        updatedAt: new Date(),
      };
    })
  );
}

export async function withOfficeTenants(
  writer: OfficeFixtureWriter,
  token: string,
  verify: (fixtures: readonly [OfficeTenant, OfficeTenant], inactiveTenant: string) => Promise<void>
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
    await verify(fixtures, inactiveTenant);
  } finally {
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
