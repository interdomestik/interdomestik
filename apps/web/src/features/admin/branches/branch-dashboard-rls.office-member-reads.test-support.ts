import { getAgentClientProfileCore } from '@/app/[locale]/(agent)/agent/clients/[id]/_core';
import { getAdminUserProfileCore } from '@/app/[locale]/admin/users/[id]/_core';
import { resolveAdminTenantAuthority } from '@/app/[locale]/admin/users/[id]/tenant-context';
import { forEachInOrder } from '@/lib/in-order';
import { getAgentMembersList } from '@interdomestik/domain-agent';
import { getUsersCore } from '@interdomestik/domain-users/admin/get-users';
import { ROLES } from '@interdomestik/shared-auth';
import { expect } from 'vitest';
import type {
  OfficeActorFactory,
  OfficeTenant,
} from './__tests__/branch-dashboard-rls.office-fixture';

export async function assertOfficeAdminMemberReads(
  officeActor: OfficeActorFactory,
  home: OfficeTenant,
  foreign: OfficeTenant,
  inactiveTenant: string
) {
  const ownMember = officeActor(home, 'member').id;
  const foreignMember = officeActor(foreign, 'member').id;
  const expectedMembers = [ownMember, home.peerMember, home.inactiveMember, home.siblingMember];

  await forEachInOrder(
    [ROLES.admin, ROLES.tenant_admin, ROLES.super_admin] as const,
    async role => {
      const actor = officeActor(home, role);
      const args = { session: actor.session, authority: actor.authority };
      const rows = await getUsersCore({ ...args, filters: { role: 'member' } });
      expect(rows).toHaveLength(expectedMembers.length);
      expect(rows.map(row => row.id)).toEqual(expect.arrayContaining(expectedMembers));
      await expect(getUsersCore({ ...args, filters: { search: foreignMember } })).resolves.toEqual(
        []
      );

      const profile = { authority: actor.authority, actor, recentClaimsLimit: 5 };
      await expect(
        getAdminUserProfileCore({ ...profile, userId: ownMember })
      ).resolves.toMatchObject({
        kind: 'ok',
        member: { id: ownMember, tenantId: home.tenantId },
      });
      await expect(getAdminUserProfileCore({ ...profile, userId: foreignMember })).resolves.toEqual(
        {
          kind: 'not_found',
        }
      );
    }
  );

  const deniedListRoles = [
    ROLES.branch_manager,
    ROLES.staff,
    ROLES.agent,
    ROLES.member,
    ROLES.auditor,
    ROLES.global_support,
  ] as const;
  await forEachInOrder(deniedListRoles, async role => {
    const actor = officeActor(home, role);
    await expect(
      getUsersCore({ session: actor.session, authority: actor.authority })
    ).rejects.toThrow('Unauthorized');
    if (role !== 'branch_manager') {
      await expect(
        getAdminUserProfileCore({
          userId: ownMember,
          authority: actor.authority,
          actor,
          recentClaimsLimit: 5,
        })
      ).resolves.toEqual({ kind: 'not_found' });
    }
  });

  const manager = officeActor(home, 'branch_manager');
  const managerProfile = { authority: manager.authority, actor: manager, recentClaimsLimit: 5 };
  await expect(
    getAdminUserProfileCore({ ...managerProfile, userId: ownMember })
  ).resolves.toMatchObject({
    kind: 'ok',
    member: { id: ownMember, branchId: home.ownBranch },
  });
  await forEachInOrder([home.siblingMember, foreignMember], async userId => {
    await expect(getAdminUserProfileCore({ ...managerProfile, userId })).resolves.toEqual({
      kind: 'not_found',
    });
  });
  const noBranch = officeActor(home, 'branch_manager', null);
  await expect(
    getAdminUserProfileCore({
      userId: ownMember,
      authority: noBranch.authority,
      actor: noBranch,
      recentClaimsLimit: 5,
    })
  ).resolves.toEqual({ kind: 'not_found' });

  const admin = officeActor(home, 'admin');
  await expect(
    getUsersCore({ session: officeActor(foreign, 'admin').session, authority: admin.authority })
  ).rejects.toThrow('Unauthorized');
  await expect(
    resolveAdminTenantAuthority({
      role: admin.role,
      authority: admin.authority,
      searchParams: { tenantId: foreign.tenantId },
    })
  ).resolves.toBe(admin.authority);

  const superAdmin = officeActor(home, 'super_admin');
  const delegated = await resolveAdminTenantAuthority({
    role: superAdmin.role,
    authority: superAdmin.authority,
    searchParams: { tenantId: foreign.tenantId },
  });
  const profile = { actor: superAdmin, authority: delegated, recentClaimsLimit: 5 };
  await expect(
    getAdminUserProfileCore({ ...profile, userId: foreignMember })
  ).resolves.toMatchObject({
    kind: 'ok',
    member: { id: foreignMember, tenantId: foreign.tenantId },
  });
  await expect(getAdminUserProfileCore({ ...profile, userId: ownMember })).resolves.toEqual({
    kind: 'not_found',
  });

  await forEachInOrder([inactiveTenant, `${inactiveTenant}-missing`], async tenantId => {
    await expect(
      resolveAdminTenantAuthority({
        role: superAdmin.role,
        authority: superAdmin.authority,
        searchParams: { tenantId },
      })
    ).resolves.toBe(superAdmin.authority);
  });
}

export async function assertOfficeAgentMemberReads(
  officeActor: OfficeActorFactory,
  home: OfficeTenant,
  foreign: OfficeTenant
) {
  const agent = officeActor(home, 'agent');
  const ownMember = officeActor(home, 'member').id;
  const foreignMember = officeActor(foreign, 'member').id;
  const roster = {
    agentId: agent.id,
    role: agent.role,
    tenantId: home.tenantId,
    authority: agent.authority,
  };
  const list = await getAgentMembersList(roster);
  expect(list.members.map(member => member.memberId)).toEqual([ownMember]);
  // The agent roster carries no claim data, even for a member who has claims (ACT-04).
  expect(Object.keys(list.members[0] ?? {}).sort((a, b) => a.localeCompare(b))).toEqual([
    'lastUpdatedAt',
    'memberId',
    'membershipNumber',
    'name',
  ]);
  expect(home.claimCount).toBeGreaterThan(0);
  await expect(getAgentMembersList({ ...roster, query: ownMember })).resolves.toMatchObject({
    members: [{ memberId: ownMember }],
  });
  await forEachInOrder(
    [home.inactiveMember, home.peerMember, home.siblingMember, foreignMember],
    async query => {
      await expect(getAgentMembersList({ ...roster, query })).resolves.toEqual({ members: [] });
    }
  );
  await expect(getAgentMembersList({ ...roster, role: 'member' })).rejects.toThrow('agent role');
  await expect(getAgentMembersList({ ...roster, agentId: home.peerAgent })).rejects.toThrow(
    'agent member authority required'
  );
  await expect(getAgentMembersList({ ...roster, tenantId: foreign.tenantId })).rejects.toThrow(
    'agent tenant changed'
  );

  const profile = { viewer: { id: agent.id, role: agent.role }, authority: agent.authority };
  await expect(
    getAgentClientProfileCore({ ...profile, memberId: ownMember })
  ).resolves.toMatchObject({
    kind: 'ok',
    member: { id: ownMember, tenantId: home.tenantId },
  });
  await forEachInOrder(
    [home.inactiveMember, home.peerMember, home.siblingMember],
    async memberId => {
      await expect(getAgentClientProfileCore({ ...profile, memberId })).resolves.toEqual({
        kind: 'forbidden',
      });
    }
  );
  await expect(getAgentClientProfileCore({ ...profile, memberId: foreignMember })).resolves.toEqual(
    {
      kind: 'not_found',
    }
  );
}
