import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { MissingTenantError } from '@interdomestik/shared-auth';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { acceptanceMocks, memberUser } from '@/lib/privacy/member-acceptance-denial.test-support';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const hoisted = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(),
  select: vi.fn(),
  limit: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: hoisted.enforceRateLimit,
}));

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (
    _authority: unknown,
    run: (tx: { select: typeof hoisted.select }) => unknown
  ) => run({ select: hoisted.select }),
}));

const query = {
  from: () => query,
  leftJoin: () => query,
  where: vi.fn((_condition: SQL) => query),
  limit: hoisted.limit,
};

function runRequest(id = 'run-1'): Request {
  return new Request(`http://localhost:3000/api/ai/runs/${id}`);
}

describe('GET /api/ai/runs/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.enforceRateLimit.mockResolvedValue(null);
    hoisted.select.mockReturnValue(query);
    acceptanceMocks.readAcceptance.mockResolvedValue({ accepted: true });
  });

  it('returns 401 when unauthenticated', async () => {
    acceptanceMocks.authorize.mockResolvedValueOnce(null);

    const response = await GET(runRequest(), { params: Promise.resolve({ id: 'run-1' }) });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'UNAUTHORIZED' });
  });

  it('returns 401 when the session is missing tenant identity', async () => {
    acceptanceMocks.authorize.mockRejectedValueOnce(new MissingTenantError());

    const response = await GET(runRequest(), { params: Promise.resolve({ id: 'run-1' }) });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'UNAUTHORIZED' });
    expect(hoisted.select).not.toHaveBeenCalled();
  });

  it('returns identical 404 responses for missing and other-requester runs', async () => {
    hoisted.limit.mockResolvedValue([
      {
        id: 'run-1',
        workflow: 'policy_extract',
        status: 'processing',
        workflowState: 'processing',
        documentId: 'document-1',
        entityType: 'policy',
        entityId: 'policy-1',
        requestedBy: 'member-2',
        runReviewStatus: 'pending',
        errorCode: null,
        errorMessage: null,
        warnings: [],
        extraction: null,
        createdAt: '2026-03-08T12:00:00.000Z',
        startedAt: '2026-03-08T12:01:00.000Z',
        completedAt: null,
      },
    ]);

    const response = await GET(runRequest(), { params: Promise.resolve({ id: 'run-1' }) });

    hoisted.limit.mockResolvedValueOnce([]);
    const missing = await GET(runRequest(), { params: Promise.resolve({ id: 'run-1' }) });
    expect(response.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await response.json()).toEqual(await missing.json());
  });

  it('refuses unaccepted sessions before reading an AI run', async () => {
    acceptanceMocks.readAcceptance.mockResolvedValueOnce({ accepted: false, missing: [] });
    const response = await GET(runRequest(), { params: Promise.resolve({ id: 'run-1' }) });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'acceptance_required' });
    expect(hoisted.select).not.toHaveBeenCalled();
  });

  it('conceals the same run from its agent requester before querying and returns extraction to its member requester', async () => {
    const runId = 'run-2';
    hoisted.limit.mockResolvedValue([
      {
        id: runId,
        workflow: 'policy_extract',
        status: 'completed',
        workflowState: 'needs_review',
        documentId: 'document-1',
        entityType: 'policy',
        entityId: 'policy-1',
        requestedBy: memberUser.id,
        runReviewStatus: 'pending',
        errorCode: null,
        errorMessage: null,
        warnings: ['Confirm deductible'],
        extraction: {
          provider: 'Carrier Co',
          policyNumber: 'POL-123',
        },
        createdAt: '2026-03-08T12:00:00.000Z',
        startedAt: '2026-03-08T12:01:00.000Z',
        completedAt: '2026-03-08T12:02:00.000Z',
      },
    ]);

    const agent = { ...memberUser, role: 'agent' };
    const authority = mintTestTenantAuthority(agent.tenantId, {
      purpose: 'session',
      userId: agent.id,
      role: agent.role,
    });
    for (const id of [runId, 'missing']) {
      acceptanceMocks.authorize.mockResolvedValueOnce({ authority, session: { user: agent } });
      const denied = await GET(runRequest(id), { params: Promise.resolve({ id }) });
      expect(denied.status).toBe(404);
      expect(await denied.text()).toBe('{"error":"Not found"}');
    }
    expect(hoisted.select).not.toHaveBeenCalled();
    expect(query.where).not.toHaveBeenCalled();
    expect(hoisted.limit).not.toHaveBeenCalled();

    const response = await GET(runRequest(runId), { params: Promise.resolve({ id: runId }) });

    expect(response.status).toBe(200);
    expect(hoisted.select).toHaveBeenCalledOnce();
    expect(query.where).toHaveBeenCalledOnce();
    const [condition] = query.where.mock.calls[0];
    const lookup = new PgDialect().sqlToQuery(condition);
    expect(lookup.sql).toContain('"ai_runs"."id" = $2');
    expect(lookup.params).toEqual([memberUser.tenantId, runId]);
    expect(hoisted.limit).toHaveBeenCalledExactlyOnceWith(1);
    await expect(response.json()).resolves.toEqual({
      id: runId,
      workflow: 'policy_extract',
      status: 'completed',
      workflowState: 'needs_review',
      reviewStatus: 'pending',
      warnings: ['Confirm deductible'],
      extraction: {
        provider: 'Carrier Co',
        policyNumber: 'POL-123',
      },
      createdAt: '2026-03-08T12:00:00.000Z',
      startedAt: '2026-03-08T12:01:00.000Z',
      completedAt: '2026-03-08T12:02:00.000Z',
      errorCode: null,
      errorMessage: null,
    });
  });

  it('returns the rate-limit response when polling exceeds the limit', async () => {
    hoisted.enforceRateLimit.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Too many requests' }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(runRequest(), { params: Promise.resolve({ id: 'run-1' }) });

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toEqual({ error: 'Too many requests' });
    expect(acceptanceMocks.authorize).not.toHaveBeenCalled();
  });
});
