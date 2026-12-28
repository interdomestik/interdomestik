import type { StaffQueueView } from '@interdomestik/domain-claims';
import { expect } from 'vitest';

export async function proveStaffQueueBound({
  prefix,
  homeTenantId,
  staffId,
  memberId,
}: Record<'prefix' | 'homeTenantId' | 'staffId' | 'memberId', string>) {
  const { and, branches, claimCaseFields, claims, dbAdmin, eq, isNull } =
    await import('@interdomestik/database');
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  const { getStaffClaimsList } = await import('@interdomestik/domain-claims');

  const branchId = `${prefix}-queue-bound`;
  const now = new Date('2026-03-15T10:00:00Z');
  const oldestId = `${branchId}-oldest`;
  const oldestTitle = 'Oldest overdue fixture';
  const filler = Array.from({ length: 2000 }, (_, index) => ({
    id: `${branchId}-${index}`,
    title: 'Newer fixture',
    updatedAt: new Date(now.getTime() + index * 1000),
    staffId: null,
  }));
  const candidates = [
    { id: oldestId, title: oldestTitle, updatedAt: new Date('2026-03-01'), staffId },
    ...filler,
  ].map(claim => ({
    ...claim,
    tenantId: homeTenantId,
    accessTenantId: homeTenantId,
    userId: memberId,
    branchId,
    category: 'property',
    companyName: 'Fixture',
    caseLifecycleState: 'submitted' as const,
  }));
  const session = { user: { id: staffId, tenantId: homeTenantId, branchId, role: 'staff' } };
  const authority = mintTestTenantAuthority(homeTenantId, {
    userId: staffId,
    role: 'staff',
    branchId,
  });
  const read = (view: StaffQueueView, search?: string) =>
    getStaffClaimsList({ authority, limit: 1, search, queue: { session, page: 1, view, now } });

  try {
    await dbAdmin.insert(branches).values({
      id: branchId,
      tenantId: homeTenantId,
      name: 'Queue bound fixture',
      slug: branchId,
    });
    for (let offset = 0; offset < candidates.length; offset += 250) {
      await dbAdmin.insert(claims).values(candidates.slice(offset, offset + 250));
    }
    await dbAdmin.insert(claimCaseFields).values({
      claimId: oldestId,
      tenantId: homeTenantId,
      updatedByStaffId: staffId,
      caseFollowUpAt: new Date('2026-03-08T10:00:00Z'),
    });

    expect(await read('all')).toMatchObject({
      claims: [{ id: filler.at(-1)?.id }],
      counts: { all: 2000, late: 1 },
      capped: true,
      assignedCap: null,
      oldestLate: { id: oldestId },
    });
    const oldestLate = { id: oldestId, source: 'case_register' };
    expect(await read('late')).toMatchObject({
      claims: [{ id: oldestId }],
      counts: { late: 1 },
      oldestLate,
    });
    expect(await read('late', oldestTitle)).toMatchObject({
      claims: [{ id: oldestId }],
      counts: { all: 1, late: 1 },
      capped: false,
      oldestLate,
    });

    await dbAdmin
      .update(claims)
      .set({ staffId })
      .where(and(eq(claims.branchId, branchId), isNull(claims.staffId)));
    expect(await read('late')).toMatchObject({
      claims: [],
      counts: { all: 2000, late: 0 },
      capped: true,
      assignedCap: 2000,
      oldestLate: null,
      nextDeadline: null,
    });
  } finally {
    await dbAdmin.delete(claimCaseFields).where(eq(claimCaseFields.claimId, oldestId));
    await dbAdmin.delete(claims).where(eq(claims.branchId, branchId));
    await dbAdmin.delete(branches).where(eq(branches.id, branchId));
  }
}
