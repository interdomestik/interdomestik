import { describe, expect, it } from 'vitest';
import {
  hoisted,
  ADMIN_CONTEXT,
  mockQueryResults,
  expectOk,
  mainConditionArgs,
} from './__tests__/admin-claims-query-fixtures';
import { getAdminClaimsV2 } from './getAdminClaimsV2';

const TENANT_A = 'eq:claims.tenantId:tenant-A';
const UNASSIGNED = 'isNull:claims.staffId';
const lifecycleIn = (...statuses: string[]) => ({ type: 'lifecycle-in', statuses });
const ACTIVE = lifecycleIn(
  'submitted',
  'submitted_to_airline',
  'verification',
  'evaluation',
  'negotiation',
  'court'
);

function countCondition(): unknown {
  return hoisted.countQuery.where.mock.calls[0]?.[0];
}

function listCondition(): unknown {
  return hoisted.mainQuery.where.mock.calls[0]?.[0];
}

describe('getAdminClaimsV2 status tabs and assignment buttons', () => {
  it.each([
    [{ status: 'active' }, ACTIVE],
    [{ status: 'draft' }, lifecycleIn('draft')],
    [{ status: 'closed' }, lifecycleIn('resolved', 'rejected')],
    [{ assigned: 'unassigned' }, UNASSIGNED],
  ])('narrows the list, the total and the paging for %j', async (filters, condition) => {
    mockQueryResults([], 7);

    const result = expectOk(
      await getAdminClaimsV2(ADMIN_CONTEXT, { ...filters, page: 2, perPage: 5 })
    );

    expect(mainConditionArgs()).toEqual([TENANT_A, condition]);
    expect(countCondition()).toEqual(listCondition());
    expect(result.pagination).toStrictEqual({ page: 2, perPage: 5, totalCount: 7, totalPages: 2 });
    expect(hoisted.mainQuery.offset).toHaveBeenCalledWith(5);
  });

  it.each(['all', '', '__bad__', 'constructor', 'resolved', 'u2', 'me'])(
    'narrows nothing for status and assigned %j',
    async value => {
      mockQueryResults([], 0);

      expectOk(await getAdminClaimsV2(ADMIN_CONTEXT, { status: value, assigned: value }));

      expect(mainConditionArgs()).toEqual([TENANT_A]);
    }
  );

  const manager = { tenantId: 'tenant-A', userId: 'bm', role: 'branch_manager', branchId: 'b1' };
  const staff = { tenantId: 'tenant-A', userId: 's1', role: 'staff', branchId: 'b1' };
  const branchless = { ...staff, branchId: null };

  it.each([
    ['branch manager', manager, [TENANT_A, 'eq:claims.branchId:b1']],
    [
      'branch manager without a branch',
      { ...manager, branchId: null },
      [TENANT_A, { type: 'sql', text: 'false' }],
    ],
    [
      'staff with a branch',
      staff,
      [TENANT_A, { type: 'or', args: ['eq:claims.branchId:b1', 'eq:claims.staffId:s1'] }],
    ],
    ['staff without a branch', branchless, [TENANT_A, 'eq:claims.staffId:s1']],
    ['another tenant', { ...ADMIN_CONTEXT, tenantId: 'tenant-B' }, ['eq:claims.tenantId:tenant-B']],
  ])('keeps the scope of a %s under every filter', async (_name, context, scope) => {
    mockQueryResults([], 0);

    expectOk(await getAdminClaimsV2(context, { status: 'closed', assigned: 'unassigned' }));

    expect(mainConditionArgs()).toEqual([
      ...scope,
      lifecycleIn('resolved', 'rejected'),
      UNASSIGNED,
    ]);
    expect(countCondition()).toEqual(listCondition());
  });

  it('counts only closed cases across stages, even when Legal is selected', async () => {
    const statuses = ['court', 'resolved'];
    const closedFilter = expect.objectContaining(lifecycleIn('resolved', 'rejected'));
    mockQueryResults([], 0);
    hoisted.readAdminClaimStats.mockImplementation(async (_tx, _context, listWhere) => {
      const closed = listWhere?.args.some((condition: unknown) =>
        closedFilter.asymmetricMatch(condition)
      );
      const matches = closed ? statuses.filter(status => status === 'resolved') : statuses;
      return {
        legal: matches.filter(status => status === 'court').length,
        completed: matches.filter(status => status === 'resolved').length,
      };
    });

    const result = expectOk(
      await getAdminClaimsV2(manager, {
        lifecycleStage: 'legal',
        status: 'closed',
        search: 'ana',
        assigned: 'unassigned',
        diasporaOrigin: 'diaspora',
      })
    );

    expect(result.stats).toMatchObject({ legal: 0, completed: 1 });
    expect(result.pagination.totalCount).toBe(0);
    const [, , statsWhere] = hoisted.readAdminClaimStats.mock.calls[0]!;
    expect(statsWhere.args).toEqual([
      TENANT_A,
      'eq:claims.branchId:b1',
      expect.objectContaining({ type: 'or' }),
      lifecycleIn('resolved', 'rejected'),
      UNASSIGNED,
      { field: 'claims.id', values: 'diaspora-subquery' },
    ]);
    expect(mainConditionArgs()).toContainEqual(lifecycleIn('court'));
    expect(countCondition()).toEqual(listCondition());
  });

  it('combines with the lifecycle stage and the search, and can answer empty', async () => {
    mockQueryResults([], 0);

    const result = expectOk(
      await getAdminClaimsV2(ADMIN_CONTEXT, {
        lifecycleStage: 'completed',
        search: 'alpha',
        status: 'draft',
        assigned: 'unassigned',
      })
    );

    expect(mainConditionArgs()).toEqual([
      TENANT_A,
      lifecycleIn('resolved', 'rejected'),
      expect.objectContaining({ type: 'or' }),
      lifecycleIn('draft'),
      UNASSIGNED,
    ]);
    expect(countCondition()).toEqual(listCondition());
    expect(result.rows).toEqual([]);
    expect(result.pagination).toMatchObject({ totalCount: 0, totalPages: 0 });
  });
});
