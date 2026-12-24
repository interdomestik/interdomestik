import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({ rows: vi.fn(), where: vi.fn() }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, run: (tx: unknown) => unknown) => {
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      where: (condition: unknown) => {
        query.where(condition);
        return chain;
      },
      limit: () => Promise.resolve(query.rows()),
    };
    return run({ select: () => chain });
  },
}));

import { readConvertedLastCoveredDay } from './converted-last-day';

describe('readConvertedLastCoveredDay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['the stored midnight end', [{ end: new Date('2028-08-31T22:00:00Z') }], '2028-08-31'],
    ['no membership', [], null],
    ['a membership without an end', [{ end: null }], null],
  ])('reads %s', async (_name, rows, expected) => {
    query.rows.mockReturnValue(rows);
    const authority = mintTestTenantAuthority('tenant-1');
    expect(await readConvertedLastCoveredDay(authority, { leadId: 'lead-1' })).toBe(expected);
    const { params, sql } = new PgDialect().sqlToQuery(query.where.mock.calls[0][0]);
    expect(sql).toContain('"tenant_id" = $1');
    expect(params).toEqual(['tenant-1', 'lead-1']);
  });
});
