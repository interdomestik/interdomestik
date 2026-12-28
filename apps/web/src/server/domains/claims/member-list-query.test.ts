import type { TenantTransaction } from '@interdomestik/database';
import { claims } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import { getMemberCasesQuery } from './member-list-query';

const run = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/database/tenant-authority-context', () => ({ withTenantAuthority: run }));

const filters = { tenantId: 'tenant_ks', userId: 'member', branchId: null, role: 'member' };
const authority = mintTestTenantAuthority(filters.tenantId, {
  userId: filters.userId,
  role: 'member',
  purpose: 'session',
});
const title = 'windscreen';
const createdAt = '2026-12-26 00:00:00';
const dueAt = '2026-12-29T00:00:00.000Z';

function setup() {
  const query = vi.fn((_sql: string, _params: unknown[]) =>
    Promise.resolve({ rows: [] as unknown[][] })
  );
  const db = drizzle(query);
  run.mockImplementation((_authority, read: (tx: TenantTransaction) => unknown) =>
    Promise.resolve(read(db as unknown as TenantTransaction))
  );
  return query;
}

function light(id: string, status = 'evaluation', matches = true) {
  return [id, filters.tenantId, filters.userId, title, status, createdAt, null, matches];
}

function full(id: string, status = 'evaluation', changed: Record<string, unknown> = {}) {
  const record: Record<string, unknown> = {
    id,
    title,
    createdAt,
    tenantId: filters.tenantId,
    userId: filters.userId,
    ...changed,
  };
  return [
    ...Object.keys(getTableColumns(claims)).map(column => record[column] ?? null),
    'Member',
    'member@example.test',
    status,
  ];
}

function request(id: string, deadline = dueAt, information = 'Send a photo') {
  return [id, `request-${id}`, information, 'Explanation', deadline];
}

function expectOwnCase(statement: string, params: unknown[]) {
  expect(statement).toContain('"claim"."tenant_id" =');
  expect(statement).toContain('"claim"."userId" =');
  expect(params).toEqual(expect.arrayContaining([filters.tenantId, filters.userId]));
}

describe('member case page and counts', () => {
  it.each([
    ['your-turn', 11],
    ['office', 8],
    ['closed', 3],
  ] as const)(
    'applies %s to the page while counting the same searched own-case relation before pagination',
    async (memberBucket, matching) => {
      const query = setup();
      const waiting = Array.from({ length: 11 }, (_, i) => `waiting-${i}`);
      query
        .mockResolvedValueOnce({
          rows: [
            ...waiting.map(id => light(id)),
            ...Array.from({ length: 8 }, (_, i) => light(`office-${i}`)),
            ...Array.from({ length: 3 }, (_, i) => light(`closed-${i}`, 'resolved')),
            light('draft', 'draft'),
            light('not-searched', 'evaluation', false),
          ],
        })
        .mockResolvedValueOnce({ rows: waiting.map(id => request(id)) });
      const started = run.mock.calls.length;
      const result = await getMemberCasesQuery(authority, {
        ...filters,
        search: title,
        memberBucket,
        page: 3,
        perPage: 10,
      });
      expect(run.mock.calls).toHaveLength(started + 1);
      expect(run).toHaveBeenLastCalledWith(authority, expect.any(Function));
      expect(query).toHaveBeenCalledTimes(2);
      const [[statement, params], [pending]] = query.mock.calls;
      expectOwnCase(statement, params);
      expect(statement).toMatch(
        /order by .*"createdAt" desc, .*"updatedAt" desc, .*"id" asc limit/
      );
      expect(params).toEqual(expect.arrayContaining(['%windscreen%', 2001]));
      expect(pending).toContain('not exists');
      expect(result).toEqual({
        rows: [],
        facets: { total: 23, matching, active: 19, draft: 1, closed: 3 },
        memberCounts: { all: 23, 'your-turn': 11, office: 8, closed: 3 },
      });
    }
  );

  it('hydrates only the selected IDs with the same own-case scope and drops changed rows', async () => {
    const query = setup();
    query
      .mockResolvedValueOnce({
        rows: [
          light('office'),
          light('stale-status'),
          light('stale-date'),
          light('stale-request'),
          light('owned-waiting'),
          light('missing'),
          light('later-page'),
        ],
      })
      .mockResolvedValueOnce({ rows: [request('stale-request'), request('owned-waiting')] })
      .mockResolvedValueOnce({
        rows: [
          full('office'),
          full('stale-status', 'resolved'),
          full('stale-date', 'evaluation', { updatedAt: createdAt }),
          full('stale-request'),
          full('owned-waiting'),
        ],
      })
      .mockResolvedValueOnce({ rows: [request('owned-waiting')] });

    const result = await getMemberCasesQuery(authority, { ...filters, search: title, perPage: 6 });
    expect(query).toHaveBeenCalledTimes(4);
    const [statement, params] = query.mock.calls[2];
    expectOwnCase(statement, params);
    expect(statement).toContain('"claim"."id" in (');
    expect(statement).toContain('"branches"."tenant_id" = "claim"."tenant_id"');
    expect(params).toEqual(
      expect.arrayContaining([
        '%windscreen%',
        'office',
        'stale-status',
        'stale-date',
        'stale-request',
        'owned-waiting',
        'missing',
      ])
    );
    expect(params).not.toContain('later-page');
    expect(result.rows.map(row => [row.claim.id, row.requestedInformation])).toEqual([
      ['owned-waiting', 'Send a photo'],
      ['office', null],
    ]);
  });

  it('fails the read instead of returning fallback counts', async () => {
    const query = setup();
    const failure = new Error('database read failed');
    query.mockRejectedValueOnce(failure);
    await expect(getMemberCasesQuery(authority, filters)).rejects.toHaveProperty('cause', failure);
  });

  it('does not execute the member request projection for an ineligible principal', async () => {
    const query = setup();
    const staff = mintTestTenantAuthority(filters.tenantId, {
      userId: 'staff',
      role: 'staff',
      purpose: 'session',
    });
    await expect(
      getMemberCasesQuery(staff, { ...filters, userId: 'staff', role: 'staff' })
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it.each([{ tenantId: 'foreign-tenant' }, { userId: 'foreign-member' }])(
    'refuses an injected scope before executing SQL: %j',
    async scope => {
      const query = setup();
      await expect(getMemberCasesQuery(authority, { ...filters, ...scope })).rejects.toThrow();
      expect(query).not.toHaveBeenCalled();
    }
  );
});
