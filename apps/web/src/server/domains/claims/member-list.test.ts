import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMemberCases } from './member-list';
import { getMemberCasesQuery } from './member-list-query';

const h = vi.hoisted(() => ({ admit: vi.fn(), transaction: vi.fn(), sql: vi.fn() }));

vi.mock('@/lib/privacy/require-member-acceptance', () => ({ requireAdmittedMember: h.admit }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: h.transaction,
}));
vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
  setTag: vi.fn(),
  withServerActionInstrumentation: (_name: string, _options: unknown, run: () => unknown) => run(),
}));
vi.mock('./member-list-query', { spy: true });

const member = { id: 'member-1', role: 'member', tenantId: 'tenant-1' };
const session = { user: member };

function authorityFor(user = member) {
  return mintTestTenantAuthority(user.tenantId, {
    userId: user.id,
    role: user.role,
    purpose: 'session',
  });
}

const authorized = { session, authority: authorityFor() };
const params = { search: 'Glass', page: 2, perPage: 10, memberBucket: 'office' } as const;

beforeEach(() => {
  vi.clearAllMocks();
  h.admit.mockReset().mockResolvedValue({ ok: true, authorized });
  const db = drizzle(h.sql);
  h.transaction.mockImplementation((_authority, read) => Promise.resolve().then(() => read(db)));
});

describe('member cases reader', () => {
  it('refuses a missing admission before asking the query', async () => {
    h.admit.mockResolvedValue({ ok: false });
    await expect(getMemberCases(params)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(getMemberCasesQuery).not.toHaveBeenCalled();
  });

  it.each(['agent', 'staff', 'admin', 'unknown'])('refuses a %s session', async role => {
    const user = { ...member, role };
    h.admit.mockResolvedValue({
      ok: true,
      authorized: { session: { user }, authority: authorityFor(user) },
    });
    await expect(getMemberCases(params)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(getMemberCasesQuery).not.toHaveBeenCalled();
  });

  it.each([{ tenantId: 'tenant-2' }, { userId: 'member-2' }])(
    'refuses a caller-supplied scope %j',
    async scope => {
      await expect(getMemberCases({ ...params, ...scope })).rejects.toBeInstanceOf(
        UnauthorizedError
      );
      expect(getMemberCasesQuery).not.toHaveBeenCalled();
    }
  );

  it.each([{ id: 'member-2' }, { tenantId: 'tenant-2' }, { role: 'staff' }, { role: 'agent' }])(
    'refuses mismatched authority %j without executing SQL',
    async scope => {
      const authority = authorityFor({ ...member, ...scope });
      h.admit.mockResolvedValue({ ok: true, authorized: { session, authority } });
      await expect(getMemberCases(params)).rejects.toBeInstanceOf(UnauthorizedError);
      expect(h.sql).not.toHaveBeenCalled();
    }
  );

  it.each(['member', 'user'])('maps the result of one query for the admitted %s', async role => {
    const user = { ...member, role, branchId: 'branch-1' };
    const authority = mintTestTenantAuthority(user.tenantId, {
      userId: user.id,
      role,
      branchId: user.branchId,
      purpose: 'session',
    });
    const memberCounts = { all: 13, 'your-turn': 1, office: 12, closed: 0 };
    const nextRequest = {
      claimId: 'case-1',
      requestId: 'request-1',
      requestedInformation: 'Glass estimate',
      dueAt: new Date('2026-12-31'),
    };
    vi.mocked(getMemberCasesQuery).mockResolvedValueOnce({
      rows: [],
      facets: { active: 13, draft: 0, closed: 0, total: 13, matching: 12 },
      memberCounts,
      nextRequest,
    });

    h.admit.mockResolvedValue({ ok: true, authorized: { session: { user }, authority } });
    const result = await getMemberCases(params);

    expect(getMemberCasesQuery).toHaveBeenCalledExactlyOnceWith({
      ...params,
      tenantId: user.tenantId,
      role,
      branchId: user.branchId,
      userId: user.id,
    });
    expect(result).toEqual({
      rows: [],
      memberCounts,
      nextRequest,
      totals: { active: 13, draft: 0, closed: 0 },
      pagination: { page: 2, perPage: 10, totalCount: 12, totalPages: 2 },
    });
  });
});
