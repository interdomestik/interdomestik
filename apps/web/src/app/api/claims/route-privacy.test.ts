import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: vi.fn(), query: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: h.session } } }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('@/server/domains/claims/list-query', () => ({ getTenantSafeClaimsListQuery: h.query }));
vi.mock('@sentry/nextjs', () => ({
  setTag: vi.fn(),
  captureException: vi.fn(),
  withServerActionInstrumentation: (_name: string, _options: unknown, run: () => unknown) => run(),
}));
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { GET } from './route';

const ownClaimRow = {
  claim: {
    id: 'owned',
    title: 'Owned case',
    status: 'submitted',
    currency: 'EUR',
    createdAt: null,
    updatedAt: null,
  },
  claimant: { name: 'Member', email: 'member@example.test' },
  staff: { name: 'Internal staff', email: 'staff@example.test' },
  branch: { id: 'branch-private', code: 'BR-PRIVATE', name: 'Internal branch' },
  unreadCount: 0,
};
const facets = { active: 1, draft: 0, closed: 0, total: 1 };

// Exercise the real domain mapper and API serializer, not a pre-sanitized DTO mock.
describe('claims API role projection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-member-viewer-key');
    h.query.mockResolvedValue({ rows: [ownClaimRow], facets });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('serializes the turn without the pending request text in the member list', async () => {
    h.session.mockResolvedValue({
      user: { id: 'member-1', tenantId: 'tenant-ks', role: 'member' },
    });
    h.query.mockResolvedValueOnce({
      rows: [{ ...ownClaimRow, requestedInformation: 'Repair estimate' }],
      facets,
      memberCounts: { all: 1, 'your-turn': 1, office: 0, closed: 0 },
    });

    const response = await GET(new Request('http://localhost/api/claims?memberView=1'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.viewer).toMatch(/^[0-9a-f]{24}$/);
    expect(body.claims[0]).toMatchObject({ id: 'owned', waitingForMember: true });
    expect(body.claims[0]).not.toHaveProperty('requestedInformation');
    expect(JSON.stringify(body)).not.toContain('Repair estimate');
  });

  it.each([true, false])(
    'publishes only the four member request facts (waiting: %s)',
    async waiting => {
      h.session.mockResolvedValue({
        user: { id: 'member-1', tenantId: 'tenant-ks', role: 'member' },
      });
      const request = {
        claimId: 'claim-1',
        requestId: 'request-b',
        requestedInformation: 'Estimate',
        dueAt: new Date('2026-12-29T00:00:00.000Z'),
      };
      h.query.mockResolvedValue({
        rows: [],
        facets,
        nextRequest: waiting ? { ...request, explanationForMember: 'Extra detail' } : null,
      });
      const member = await GET(new Request('http://localhost/api/claims?memberView=1'));
      expect(await member.json()).toHaveProperty(
        'nextRequest',
        waiting ? { ...request, dueAt: request.dueAt.toISOString() } : null
      );
      h.session.mockResolvedValue({
        user: { id: 'staff-1', tenantId: 'tenant-ks', role: 'staff' },
      });
      const staffView = await GET(new Request('http://localhost/api/claims'));
      expect(staffView.status).toBe(200);
      expect(await staffView.json()).not.toHaveProperty('nextRequest');
    }
  );

  it('fails the member projection before reading rows when it cannot issue a viewer', async () => {
    vi.stubEnv('BETTER_AUTH_SECRET', undefined);
    h.session.mockResolvedValue({
      user: { id: 'member-1', tenantId: 'tenant-ks', role: 'member' },
    });
    const response = await GET(new Request('http://localhost/api/claims?memberView=1'));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: 'Internal Server Error',
    });
    expect(h.query).not.toHaveBeenCalled();
  });

  it.each(['member', 'user'])('minimizes operational data for %s', async role => {
    h.session.mockResolvedValue({ user: { id: 'member-1', tenantId: 'tenant-ks', role } });
    const response = await GET(new Request('http://localhost/api/claims?scope=admin'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.claims[0]).toMatchObject({
      id: 'owned',
      title: 'Owned case',
      staffEmail: null,
      staffName: null,
      branchId: null,
      branchCode: null,
      branchName: null,
    });
    expect(JSON.stringify(body)).not.toContain('staff@example.test');
    expect(JSON.stringify(body)).not.toContain('BR-PRIVATE');
    expect(body.totalCount).toBe(1);
  });

  it.each(['', '?scope=member', '?scope=admin', '?scope=agent_queue'])(
    'refuses an agent before reading claims at %s',
    async query => {
      h.session.mockResolvedValue({
        user: { id: 'agent-1', tenantId: 'tenant-ks', role: 'agent', branchId: 'ks_branch_a' },
      });
      const response = await GET(new Request(`http://localhost/api/claims${query}`));
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({ error: 'FORBIDDEN' });
      expect(h.query).not.toHaveBeenCalled();
    }
  );

  it.each(['member', 'staff', 'tenant_admin'])(
    'refuses the retired agent queue for %s even when another scope precedes it',
    async role => {
      h.session.mockResolvedValue({ user: { id: 'user-1', tenantId: 'tenant-ks', role } });
      const response = await GET(
        new Request('http://localhost/api/claims?scope=member&scope=agent_queue')
      );
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({ error: 'FORBIDDEN' });
      expect(h.query).not.toHaveBeenCalled();
    }
  );

  it.each(['unknown', undefined])(
    'refuses raw role %s before projecting or reading claims',
    async role => {
      h.session.mockResolvedValue({ user: { id: 'member-1', tenantId: 'tenant-ks', role } });
      const response = await GET(new Request('http://localhost/api/claims?scope=admin'));
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({ error: 'FORBIDDEN' });
      expect(h.query).not.toHaveBeenCalled();
    }
  );

  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    h.session.mockResolvedValue({
      user: { id: 'fixture-member', role: 'member', tenantId: 'tenant_mk' },
    });
    const response = await GET(new Request('http://localhost/api/claims'));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'acceptance_required' });
    expect(h.query).not.toHaveBeenCalled();
  });

  it('reads under the authority minted from the same session it scopes to', async () => {
    h.session.mockResolvedValue({
      user: { id: 'member-1', tenantId: 'tenant-ks', role: 'member' },
    });
    const response = await GET(new Request('http://localhost/api/claims?userId=other&tenantId=x'));
    expect(response.status).toBe(200);
    const [authority, filters, expectedTenantId] = h.query.mock.calls[0];
    expect(readTenantAuthority(authority)).toMatchObject({
      tenantId: 'tenant-ks',
      purpose: 'session',
      principal: { userId: 'member-1', role: 'member' },
    });
    expect(filters).toMatchObject({ tenantId: 'tenant-ks', userId: 'member-1' });
    expect(expectedTenantId).toBe('tenant-ks');
  });

  it('refuses a session without a tenant before reading', async () => {
    h.session.mockResolvedValue({ user: { id: 'member-1', role: 'member' } });
    const response = await GET(new Request('http://localhost/api/claims'));
    expect(response.status).toBe(401);
    expect(h.query).not.toHaveBeenCalled();
  });

  it('refuses a session without a tenant even when the query supplies an identity', async () => {
    h.session.mockResolvedValue({ user: { id: 'member-1', role: 'member' } });
    const response = await GET(
      new Request('http://localhost/api/claims?tenantId=tenant-ks&userId=member-2&role=admin')
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'UNAUTHORIZED' });
    expect(h.query).not.toHaveBeenCalled();
  });

  it('refuses an unadmitted session role even when the query supplies an admitted role', async () => {
    h.session.mockResolvedValue({
      user: { id: 'fixture-member', role: 'inactive_fixture_role', tenantId: 'tenant-ks' },
    });
    const response = await GET(
      new Request('http://localhost/api/claims?userId=member-2&role=admin&scope=admin')
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'FORBIDDEN' });
    expect(h.query).not.toHaveBeenCalled();
  });

  it.each(['staff', 'branch_manager', 'admin', 'tenant_admin', 'super_admin'])(
    'retains authorized operational data for %s',
    async role => {
      h.session.mockResolvedValue({ user: { id: 'operator-1', tenantId: 'tenant-ks', role } });
      const response = await GET(new Request('http://localhost/api/claims?scope=member'));
      expect(response.status).toBe(200);
      expect((await response.json()).claims[0]).toMatchObject({
        staffEmail: 'staff@example.test',
        staffName: 'Internal staff',
        branchId: 'branch-private',
        branchCode: 'BR-PRIVATE',
        branchName: 'Internal branch',
      });
    }
  );
});
