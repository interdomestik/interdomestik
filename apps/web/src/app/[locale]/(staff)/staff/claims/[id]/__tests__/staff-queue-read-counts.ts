import type { AssignedClaimAttention } from '@interdomestik/domain-claims';
import type { StaffQueuePage, StaffQueueView } from '@interdomestik/domain-claims';
import { PostgresJsSession } from 'drizzle-orm/postgres-js';
import { expect, vi } from 'vitest';

export async function assertStaffQueueReadCounts(
  read: (
    view: StaffQueueView,
    page: number,
    search: string | undefined,
    limit: number
  ) => Promise<StaffQueuePage | null>,
  ids: { first: string; late: string; free: string }
) {
  const prepare = vi.spyOn(PostgresJsSession.prototype, 'prepareQuery');
  const readCount = () =>
    prepare.mock.calls.filter(
      ([query]) => /^select\b/i.test(query.sql) && !/\bset_config\(/i.test(query.sql)
    ).length;
  try {
    expect((await read('all', 1, undefined, 1))?.claims.map(claim => claim.id)).toEqual([
      ids.first,
    ]);
    const oneRow = readCount();
    expect(oneRow).toBeGreaterThan(0);
    expect(oneRow).toBeLessThanOrEqual(5);
    prepare.mockClear();

    const expected = {
      all: [ids.first, ids.late, ids.free],
      office: [ids.late, ids.free],
      member: [ids.first],
      late: [ids.first, ids.late],
    };
    for (const view of ['all', 'office', 'member', 'late'] satisfies StaffQueueView[]) {
      const result = await read(view, 1, undefined, 20);
      expect(result?.claims.map(claim => claim.id)).toEqual(expected[view]);
      expect(result?.counts[view]).toBe(expected[view].length);
      expect(readCount()).toBe(oneRow);
      prepare.mockClear();
    }
  } finally {
    prepare.mockRestore();
  }
}

export async function assertAttentionParity(
  detail: (id: string) => Promise<AssignedClaimAttention | undefined>,
  [firstRow, lateRow, freeRow]: ReadonlyArray<Record<string, AssignedClaimAttention> | undefined>,
  {
    first,
    late,
    free,
    hidden,
  }: { first: string; late: string; free: string; hidden: readonly string[] }
) {
  expect(await detail(first)).toEqual(firstRow?.[first]);
  expect(await detail(late)).toEqual(lateRow?.[late]);
  for (const id of hidden) {
    expect(await detail(id)).toEqual(freeRow?.[free]);
  }
}
