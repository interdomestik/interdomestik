import type { TenantTransaction } from '@interdomestik/database';
import { claims } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import { getMemberCasesQuery } from './member-list-query';

const { admit, run } = vi.hoisted(() => ({ admit: vi.fn(), run: vi.fn() }));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({ requireAdmittedMember: admit }));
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
  admit.mockReset().mockResolvedValue({ ok: true, authorized: { authority } });
  run.mockClear();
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
      const candidates = [
        ...waiting.map(id => light(id)),
        ...Array.from({ length: 8 }, (_, i) => light(`office-${i}`)),
        ...Array.from({ length: 3 }, (_, i) => light(`closed-${i}`, 'resolved')),
        light('draft', 'draft'),
        light('not-searched', 'evaluation', false),
      ];
      const requests = waiting.map(id => request(id));
      for (const rows of [candidates, requests, candidates, requests]) {
        query.mockResolvedValueOnce({ rows });
      }
      const started = run.mock.calls.length;
      const result = await getMemberCasesQuery({
        ...filters,
        search: title,
        memberBucket,
        page: 3,
        perPage: 10,
      });
      expect(run.mock.calls).toHaveLength(started + 1);
      expect(run).toHaveBeenLastCalledWith(authority, expect.any(Function));
      expect(query).toHaveBeenCalledTimes(4);
      const [[statement, params], [pending]] = query.mock.calls;
      expectOwnCase(statement, params);
      expect(statement).toMatch(
        /order by .*"createdAt" desc, .*"updatedAt" desc, .*"id" asc limit/
      );
      expect(params).toEqual(expect.arrayContaining(['%windscreen%', 2001]));
      expect(pending).toContain('not exists');
      expect(result).toEqual({
        rows: [],
        nextRequest: {
          claimId: 'waiting-0',
          requestId: 'request-waiting-0',
          requestedInformation: 'Send a photo',
          dueAt: new Date(dueAt),
        },
        facets: { total: 23, matching, active: 19, draft: 1, closed: 3 },
        memberCounts: { all: 23, 'your-turn': 11, office: 8, closed: 3 },
      });
    }
  );

  it('hydrates only the selected IDs and rechecks both complete inputs in order', async () => {
    const query = setup();
    const candidates = [light('office'), light('waiting')];
    const requests = [request('waiting')];
    for (const rows of [candidates, requests, [full('waiting')], candidates, requests]) {
      query.mockResolvedValueOnce({ rows });
    }
    const result = await getMemberCasesQuery({ ...filters, search: title, perPage: 1 });
    expect(query).toHaveBeenCalledTimes(5);
    const [statement, params] = query.mock.calls[2];
    expectOwnCase(statement, params);
    expect(statement).toContain('"claim"."id" in (');
    expect(statement).toContain('"branches"."tenant_id" = "claim"."tenant_id"');
    expect(params).toEqual(expect.arrayContaining(['%windscreen%', 'waiting']));
    expect(params).not.toContain('office');
    expect(query.mock.calls[3]).toEqual(query.mock.calls[0]);
    expect(query.mock.calls[4]).toEqual(query.mock.calls[1]);
    expect(result.rows.map(row => [row.claim.id, row.requestedInformation])).toEqual([
      ['waiting', 'Send a photo'],
    ]);
  });

  it.each([
    { name: 'a second request changes', changeSecond: true },
    {
      name: 'an off-page waiting case closes',
      nextCandidates: [light('first'), light('waiting', 'rejected')],
    },
    {
      name: 'a new case arrives',
      nextCandidates: [light('new'), light('first'), light('waiting')],
    },
    {
      name: 'a new case arrives on an empty page',
      nextCandidates: [light('new'), light('first'), light('waiting')],
      page: 3,
    },
    { name: 'a full row disagrees with its candidate', fullRows: [full('first', 'rejected')] },
  ])(
    'refuses the whole read when $name',
    async ({ changeSecond, nextCandidates, fullRows, page }) => {
      const query = setup();
      const candidates = [light('first'), light('waiting')];
      const requests = [
        request('waiting', '2026-12-30T00:00:00.000Z'),
        ['waiting', 'second-request', 'Another photo', 'Explanation', '2026-12-31T00:00:00.000Z'],
      ];
      query.mockResolvedValueOnce({ rows: candidates }).mockResolvedValueOnce({ rows: requests });
      if (!page) query.mockResolvedValueOnce({ rows: fullRows ?? [full('first')] });
      query.mockResolvedValueOnce({ rows: nextCandidates ?? candidates });
      const nextRequests = changeSecond
        ? requests.map((row, index) =>
            index === 1 ? [row[0], row[1], 'Changed text', row[3], row[4]] : row
          )
        : requests;
      query.mockResolvedValueOnce({ rows: nextRequests });
      await expect(
        getMemberCasesQuery({ ...filters, perPage: 1, page, memberBucket: 'office' })
      ).rejects.toHaveProperty('name', 'MemberCaseSnapshotChanged');
    }
  );

  it('fails the read instead of returning fallback counts', async () => {
    const query = setup();
    const failure = new Error('database read failed');
    query.mockRejectedValueOnce(failure);
    await expect(getMemberCasesQuery(filters)).rejects.toHaveProperty('cause', failure);
  });

  it('refuses a missing admission before opening the transaction', async () => {
    const query = setup();
    admit.mockResolvedValue({ ok: false });
    await expect(getMemberCasesQuery(filters)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(admit).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it.each(['agent', 'staff'])('refuses a %s principal before executing SQL', async role => {
    const query = setup();
    const ineligible = mintTestTenantAuthority(filters.tenantId, {
      userId: role,
      role,
      purpose: 'session',
    });
    admit.mockResolvedValue({ ok: true, authorized: { authority: ineligible } });
    await expect(getMemberCasesQuery({ ...filters, userId: role, role })).rejects.toBeInstanceOf(
      UnauthorizedError
    );
    expect(query).not.toHaveBeenCalled();
  });

  it.each([{ tenantId: 'foreign-tenant' }, { userId: 'foreign-member' }])(
    'refuses an injected scope before executing SQL: %j',
    async scope => {
      const query = setup();
      await expect(getMemberCasesQuery({ ...filters, ...scope })).rejects.toBeInstanceOf(
        UnauthorizedError
      );
      expect(query).not.toHaveBeenCalled();
    }
  );
});
