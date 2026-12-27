// v2.0.0-ops — Admin Claims lifecycle hardening
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memberListViewer } from '@/server/domains/claims/member-list-viewer';
import { MissingTenantError } from '@interdomestik/shared-auth';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { GET } from './route';

const hoisted = vi.hoisted(() => ({
  authorizeSessionTenant: vi.fn(),
  enforceRateLimit: vi.fn(),
  getClaimsListV2: vi.fn(),
  readOwnAcceptanceState: vi.fn(),
  setTag: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: hoisted.authorizeSessionTenant,
}));

const user = { id: 'user-1', role: 'user', tenantId: 'tenant_mk' };
const AUTHORIZED = {
  session: { user },
  authority: mintTestTenantAuthority(user.tenantId, { userId: user.id, role: user.role }),
};

vi.mock('@interdomestik/database/tenant-authority', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database/tenant-authority')>();
  return {
    ...actual,
    readTenantAuthority: (authority: Parameters<typeof actual.readTenantAuthority>[0]) => ({
      ...actual.readTenantAuthority(authority),
      purpose: 'session',
    }),
  };
});

vi.mock('@interdomestik/domain-privacy/acceptance', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-privacy/acceptance')>()),
  readOwnAcceptanceState: hoisted.readOwnAcceptanceState,
}));

vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: hoisted.enforceRateLimit,
}));

vi.mock('@/server/domains/claims', () => ({
  getClaimsListV2: hoisted.getClaimsListV2,
}));

vi.mock('@sentry/nextjs', () => ({
  setTag: hoisted.setTag,
}));

describe('GET /api/claims', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-member-viewer-key');
    hoisted.enforceRateLimit.mockResolvedValue(null);
    hoisted.readOwnAcceptanceState.mockResolvedValue({ accepted: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('applies rate limits before resolving session or acceptance', async () => {
    hoisted.enforceRateLimit.mockResolvedValueOnce(new Response(null, { status: 429 }));
    const response = await GET(new Request('http://localhost:3000/api/claims'));
    expect(response.status).toBe(429);
    expect(hoisted.authorizeSessionTenant).not.toHaveBeenCalled();
    expect(hoisted.readOwnAcceptanceState).not.toHaveBeenCalled();
  });

  it('returns 401 when unauthenticated', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(null);

    const request = new Request('http://localhost:3000/api/claims');
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data).toEqual({ error: 'UNAUTHORIZED' });
    expect(hoisted.getClaimsListV2).not.toHaveBeenCalled();
  });

  it('returns 401 when the session has no tenant', async () => {
    hoisted.authorizeSessionTenant.mockRejectedValue(new MissingTenantError());

    const response = await GET(new Request('http://localhost:3000/api/claims'));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'UNAUTHORIZED' });
    expect(hoisted.getClaimsListV2).not.toHaveBeenCalled();
  });

  it('refuses an unaccepted member before reading claims', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(AUTHORIZED);
    hoisted.readOwnAcceptanceState.mockResolvedValue({ accepted: false, missing: [] });

    const response = await GET(new Request('http://localhost:3000/api/claims'));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'acceptance_required' });
    expect(hoisted.getClaimsListV2).not.toHaveBeenCalled();
  });

  it('does not report a session lookup failure as a denial', async () => {
    hoisted.authorizeSessionTenant.mockRejectedValue(new Error('auth store unavailable'));

    await expect(GET(new Request('http://localhost:3000/api/claims'))).rejects.toThrow(
      'auth store unavailable'
    );
    expect(hoisted.getClaimsListV2).not.toHaveBeenCalled();
  });

  it('returns the admitted viewer even for an empty filtered page with injected identity', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(AUTHORIZED);
    const memberCounts = { all: 19, 'your-turn': 11, office: 5, closed: 3 };
    hoisted.getClaimsListV2.mockResolvedValue({
      rows: [],
      memberCounts,
      totals: { active: 16, draft: 0, closed: 3 },
      pagination: { page: 3, perPage: 10, totalCount: 11, totalPages: 2 },
    });
    const url = new URL(
      'http://localhost:3000/api/claims?memberView=1&status=your-turn&page=3&search=case'
    );
    const foreign = { id: 'foreign-user', tenantId: 'foreign-tenant' };
    const foreignViewer = memberListViewer(foreign);
    url.searchParams.set('userId', foreign.id);
    url.searchParams.set('tenantId', foreign.tenantId);
    url.searchParams.set('viewer', foreignViewer);
    const response = await GET(new Request(url, { headers: { 'x-viewer': foreignViewer } }));
    expect(response.status).toBe(200);
    expect(hoisted.getClaimsListV2).toHaveBeenCalledExactlyOnceWith(AUTHORIZED, {
      memberView: true,
      memberBucket: 'your-turn',
      page: 3,
      perPage: 10,
      statusFilter: undefined,
      search: 'case',
    });
    expect(await response.json()).toMatchObject({
      viewer: memberListViewer(user),
      memberCounts,
      claims: [],
      totalCount: 11,
    });
  });

  it('refuses the member projection without current acceptance', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(AUTHORIZED);
    hoisted.readOwnAcceptanceState.mockResolvedValue({ accepted: false, missing: [] });
    const response = await GET(
      new Request('http://localhost:3000/api/claims?memberView=1&status=office')
    );
    expect(response.status).toBe(403);
    expect(hoisted.getClaimsListV2).not.toHaveBeenCalled();
  });

  it('returns a failed member read without leaking database details', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(AUTHORIZED);
    hoisted.getClaimsListV2.mockRejectedValueOnce(new Error('private database diagnostics'));
    const response = await GET(new Request('http://localhost:3000/api/claims?memberView=1'));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: 'Internal Server Error' });
  });

  it('resolves the session authority from the request headers', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(AUTHORIZED);
    hoisted.getClaimsListV2.mockResolvedValue({
      rows: [],
      totals: { active: 0, draft: 0, closed: 0 },
      pagination: { page: 1, perPage: 10, totalCount: 0, totalPages: 0 },
    });
    const request = new Request('http://localhost:3000/api/claims', {
      headers: { cookie: 'session=abc' },
    });

    await GET(request);

    expect(hoisted.authorizeSessionTenant).toHaveBeenCalledWith(request.headers);
  });

  it('returns claims list with ISO dates', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(AUTHORIZED);

    const createdAt = new Date('2025-01-01T00:00:00.000Z');
    const updatedAt = new Date('2025-01-02T00:00:00.000Z');
    hoisted.getClaimsListV2.mockResolvedValue({
      rows: [
        {
          id: 'claim-1',
          title: 'T',
          status: 'submitted',
          statusLabelKey: 'claims.status.submitted',
          currentStage: 'submitted',
          currentOwnerRole: 'staff',
          isStuck: false,
          daysInCurrentStage: 2,
          claimantName: 'Name',
          claimantEmail: 'Email',
          branchId: 'branch-1',
          branchCode: 'BR-01',
          branchName: 'Branch',
          staffName: 'Staff Name',
          staffEmail: 'staff@example.com',
          assignedAt: null,
          amount: '10',
          currency: 'USD',
          createdAt,
          updatedAt,
          unreadCount: 2,
          category: 'cat',
        },
      ],
      totals: { active: 1, draft: 0, closed: 0 },
      pagination: { page: 1, perPage: 10, totalCount: 1, totalPages: 1 },
    });

    const request = new Request(
      'http://localhost:3000/api/claims?page=1&status=active&search=alpha'
    );
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(hoisted.getClaimsListV2).toHaveBeenCalledWith(AUTHORIZED, {
      page: 1,
      perPage: 10,
      statusFilter: 'active',
      search: 'alpha',
    });
    expect(data).toEqual({
      success: true,
      claims: [
        {
          id: 'claim-1',
          title: 'T',
          status: 'submitted',
          statusLabelKey: 'claims.status.submitted',
          currentStage: 'submitted',
          currentOwnerRole: 'staff',
          isStuck: false,
          daysInCurrentStage: 2,
          claimantName: 'Name',
          claimantEmail: 'Email',
          branchId: 'branch-1',
          branchCode: 'BR-01',
          branchName: 'Branch',
          staffName: 'Staff Name',
          staffEmail: 'staff@example.com',
          assignedAt: null,
          amount: '10',
          currency: 'USD',
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
          category: 'cat',
          unreadCount: 2,
        },
      ],
      page: 1,
      perPage: 10,
      totalCount: 1,
      totalPages: 1,
      totals: { active: 1, draft: 0, closed: 0 },
    });
    expect(hoisted.setTag).toHaveBeenCalledWith('slo_alert', 'd07.api.claims.latency');
  });

  it('returns 500 when domain throws', async () => {
    hoisted.authorizeSessionTenant.mockResolvedValue(AUTHORIZED);
    hoisted.getClaimsListV2.mockRejectedValue(new Error('Boom'));

    const request = new Request('http://localhost:3000/api/claims');
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data).toEqual({ success: false, error: 'Boom' });
  });
});
