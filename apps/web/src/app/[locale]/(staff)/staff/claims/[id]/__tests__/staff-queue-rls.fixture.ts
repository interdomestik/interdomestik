import { randomUUID } from 'node:crypto';
import type { StaffQueueOptions } from '@interdomestik/domain-claims';
import { expect } from 'vitest';
import { assertAttentionParity, assertStaffQueueReadCounts } from './staff-queue-read-counts';
export async function proveStaffQueue({
  prefix,
  homeTenantId,
  otherTenantId,
  staffId,
  otherStaffId,
  memberId,
  foreignMemberId,
}: Record<
  | 'prefix'
  | 'homeTenantId'
  | 'otherTenantId'
  | 'staffId'
  | 'otherStaffId'
  | 'memberId'
  | 'foreignMemberId',
  string
>) {
  const { branches, claimCaseFields, claimInformationRequests, claims, dbAdmin, inArray, user } =
    await import('@interdomestik/database');
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  const { getStaffClaimsList, readStaffCaseQueueAttention } =
    await import('@interdomestik/domain-claims');
  const branchId = `${prefix}-queue-main`;
  const secondBranch = `${prefix}-queue-second`;
  const foreignStaff = `${prefix}-queue-foreign`;
  const noAssignment = `${prefix}-queue-no-assignment`;
  const now = new Date('2026-03-15T10:00:00Z');
  const id = (suffix: string) => `${prefix}-queue-${suffix}`;
  const first = id('first');
  const late = id('late');
  const free = id('unassigned');
  const colleague = id('colleague');
  const otherOffice = id('other-office');
  const otherTenant = id('other-tenant');
  const claimIds = [first, late, free, colleague, otherOffice, otherTenant];
  const claimsInQueue = [
    { id: first, staffId, updatedAt: now },
    { id: late, staffId, updatedAt: new Date('2026-03-14') },
    { id: free, staffId: null, updatedAt: new Date('2026-03-13') },
    { id: colleague, staffId: otherStaffId },
    { id: otherOffice, staffId, branchId: secondBranch },
    {
      id: otherTenant,
      staffId: foreignStaff,
      tenantId: otherTenantId,
      userId: foreignMemberId,
      branchId: null,
    },
  ];
  const session = { user: { id: staffId, tenantId: homeTenantId, branchId, role: 'staff' } };
  const authority = mintTestTenantAuthority(homeTenantId, {
    userId: staffId,
    role: 'staff',
    branchId,
  });
  const read = (view: StaffQueueOptions['view'], page = 1, search?: string, limit = 1) =>
    getStaffClaimsList({
      authority,
      limit,
      search,
      queue: { session, page, view, now },
    });
  try {
    await dbAdmin.insert(branches).values([
      { id: branchId, tenantId: homeTenantId, name: 'Fixture office', slug: branchId },
      {
        id: secondBranch,
        tenantId: homeTenantId,
        name: 'Second fixture office',
        slug: secondBranch,
      },
    ]);
    await dbAdmin.insert(user).values(
      [
        {
          id: foreignStaff,
          tenantId: otherTenantId,
          email: `${foreignStaff}@example.test`,
          role: 'staff',
        },
        {
          id: noAssignment,
          tenantId: homeTenantId,
          email: `${noAssignment}@example.test`,
          role: 'staff',
          branchId,
        },
      ].map(actor => ({
        ...actor,
        name: 'Queue fixture worker',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      }))
    );
    await dbAdmin.insert(claims).values(
      claimsInQueue.map((claim, index) => ({
        tenantId: homeTenantId,
        userId: memberId,
        branchId,
        category: 'property',
        claimNumber: `${prefix}-Q${index}`,
        title: `Fixture queue ${index}`,
        companyName: 'Fixture',
        caseLifecycleState: 'submitted' as const,
        accessTenantId: claim.tenantId ?? homeTenantId,
        ...claim,
      }))
    );
    await dbAdmin.insert(claimInformationRequests).values(
      [
        {
          claimId: first,
          dueAt: new Date('2026-03-16T10:00:00Z'),
          requestedInformation: 'Repair photo',
        },
        {
          claimId: first,
          dueAt: new Date('2026-03-10T10:00:00Z'),
          requestedInformation: 'Repair report',
        },
        {
          claimId: late,
          dueAt: new Date('2026-03-17T10:00:00Z'),
          requestedInformation: 'Repair estimate',
        },
        {
          claimId: colleague,
          dueAt: new Date('2026-03-07T10:00:00Z'),
          requestedInformation: 'Private repair file',
          responsibleStaffId: otherStaffId,
          createdByStaffId: otherStaffId,
        },
        {
          claimId: otherOffice,
          dueAt: new Date('2026-03-06T10:00:00Z'),
          requestedInformation: 'Private repair file',
        },
        {
          claimId: otherTenant,
          dueAt: new Date('2026-03-05T10:00:00Z'),
          requestedInformation: 'Private repair file',
          tenantId: otherTenantId,
          responsibleStaffId: foreignStaff,
          createdByStaffId: foreignStaff,
        },
      ].map(request => ({
        tenantId: homeTenantId,
        correlationId: randomUUID(),
        createdByStaffId: staffId,
        responsibleStaffId: staffId,
        explanationForMember: 'Synthetic request',
        slaPosture: 'incomplete' as const,
        ...request,
      }))
    );
    await dbAdmin.insert(claimCaseFields).values([
      {
        claimId: late,
        tenantId: homeTenantId,
        updatedByStaffId: staffId,
        caseFollowUpAt: new Date('2026-03-08T10:00:00Z'),
      },
      {
        claimId: otherOffice,
        tenantId: homeTenantId,
        updatedByStaffId: staffId,
        caseFollowUpAt: new Date('2026-03-04T10:00:00Z'),
      },
      {
        claimId: otherTenant,
        tenantId: otherTenantId,
        updatedByStaffId: foreignStaff,
        caseFollowUpAt: new Date('2026-03-03T10:00:00Z'),
      },
    ]);
    await assertStaffQueueReadCounts(read, { first, late, free });
    const pageOne = await read('all');
    const pageTwo = await read('all', 2);
    const pageThree = await read('all', 3);
    expect(pageOne?.claims.map(row => row.id)).toEqual([first]);
    expect(pageTwo?.claims.map(row => row.id)).toEqual([late]);
    expect(pageThree?.claims.map(row => row.id)).toEqual([free]);
    for (const page of [pageOne, pageTwo, pageThree]) {
      expect(page?.counts).toEqual({ all: 3, office: 2, member: 1, late: 2 });
      expect(page?.oldestLate).toMatchObject({ id: late, source: 'case_register' });
      expect(page?.nextDeadline).toMatchObject({
        id: first,
        dueAt: '2026-03-16T10:00:00.000Z',
        source: 'member_request',
      });
    }
    expect(pageTwo?.attention[late]).toMatchObject({ nextActor: 'staff', task: 'register' });
    expect(pageThree?.attention[free]?.deadline).toBeUndefined();
    await assertAttentionParity(
      id => readStaffCaseQueueAttention(session, authority, id, now),
      [pageOne?.attention, pageTwo?.attention, pageThree?.attention],
      { first, late, free, hidden: [colleague, otherOffice, otherTenant] }
    );
    expect((await read('office'))?.claims.map(row => row.id)).toEqual([late]);
    expect((await read('office', 2))?.claims.map(row => row.id)).toEqual([free]);
    expect((await read('member'))?.claims.map(row => row.id)).toEqual([first]);
    expect((await read('late'))?.claims.map(row => row.id)).toEqual([first]);
    expect((await read('late', 2))?.claims.map(row => row.id)).toEqual([late]);
    expect(await read('office', 2, 'repair')).toMatchObject({
      page: 1,
      counts: { all: 2, office: 1, member: 1, late: 2 },
      claims: [{ id: late }],
    });
    expect((await read('office', 1, 'Repair photo'))?.claims).toEqual([]);
    expect((await read('member', 1, 'Fixture queue 0'))?.claims.map(row => row.id)).toEqual([
      first,
    ]);
    expect((await read('late', 1, `${prefix}-Q1`))?.claims.map(row => row.id)).toEqual([late]);
    expect(await read('all', 2, 'Private repair file')).toMatchObject({
      page: 1,
      counts: { all: 0, office: 0, member: 0, late: 0 },
      claims: [],
      oldestLate: null,
      nextDeadline: null,
    });
    const branchless = mintTestTenantAuthority(homeTenantId, { userId: staffId, role: 'staff' });
    expect(
      await getStaffClaimsList({
        authority: branchless,
        limit: 20,
        search: 'Foreign fixture',
        queue: {
          session: { user: { ...session.user, branchId: null } },
          page: 1,
          view: 'all',
          now,
        },
      })
    ).toMatchObject({ claims: [], counts: { all: 0, office: 0, member: 0, late: 0 } });
    const unassignedAuthority = mintTestTenantAuthority(homeTenantId, {
      userId: noAssignment,
      role: 'staff',
      branchId,
    });
    const unassigned = await getStaffClaimsList({
      authority: unassignedAuthority,
      limit: 20,
      queue: {
        session: { user: { ...session.user, id: noAssignment } },
        page: 1,
        view: 'all',
        now,
      },
    });
    expect(unassigned).toMatchObject({
      counts: { all: 1, office: 1, member: 0, late: 0 },
      claims: [{ id: free }],
      oldestLate: null,
      nextDeadline: null,
    });
    const manager = mintTestTenantAuthority(homeTenantId, {
      userId: noAssignment,
      role: 'branch_manager',
      branchId,
    });
    const compareIds = (left: string, right: string) => left.localeCompare(right);
    expect(
      (await getStaffClaimsList({ authority: manager, limit: 20 }))
        ?.map(row => row.id)
        .sort(compareIds)
    ).toEqual([first, late, free, colleague].sort(compareIds));
    expect(
      await getStaffClaimsList({
        authority: manager,
        limit: 20,
        queue: { session, page: 1, view: 'all', now },
      })
    ).toBeNull();
  } finally {
    await dbAdmin.delete(claimCaseFields).where(inArray(claimCaseFields.claimId, claimIds));
    await dbAdmin
      .delete(claimInformationRequests)
      .where(inArray(claimInformationRequests.claimId, claimIds));
    await dbAdmin.delete(claims).where(inArray(claims.id, claimIds));
    await dbAdmin.delete(user).where(inArray(user.id, [noAssignment, foreignStaff]));
    await dbAdmin.delete(branches).where(inArray(branches.id, [branchId, secondBranch]));
  }
}
