import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import {
  MULTIPART,
  sameOriginWriteHeaders,
  testWriteRefusals,
} from '@/test/session-write.test-support';
import { type NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getSession: vi.fn(),
  enforceRateLimit: vi.fn(),
  analyzePolicyImages: vi.fn(),
  analyzePolicyText: vi.fn(),
  inngestSend: vi.fn(),
  upload: vi.fn(),
  returning: vi.fn(),
  values: vi.fn(),
  transaction: vi.fn(),
  withTenantContext: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: hoisted.getSession,
    },
  },
}));

vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: hoisted.enforceRateLimit,
}));

vi.mock('@/lib/ai/policy-analyzer', () => ({
  analyzePolicyImages: hoisted.analyzePolicyImages,
  analyzePolicyText: hoisted.analyzePolicyText,
}));

vi.mock('@/lib/inngest/client', () => ({
  inngest: {
    send: hoisted.inngestSend,
  },
}));

vi.mock('@interdomestik/database', () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        upload: hoisted.upload,
      }),
    },
  }),
  db: {
    transaction: hoisted.transaction,
  },
  withTenantContext: hoisted.withTenantContext,
}));

describe('POST /api/policies/analyze', () => {
  testWriteRefusals({
    route: '/api/policies/analyze',
    contentType: MULTIPART,
    handle: async request => (await import('./route')).POST(request),
    effects: [hoisted.getSession, hoisted.enforceRateLimit, hoisted.withTenantContext],
  });

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    hoisted.getSession.mockResolvedValue({
      user: { id: 'user-1', role: 'member', tenantId: 'tenant_mk' },
    });
    hoisted.enforceRateLimit.mockResolvedValue(null);
    hoisted.analyzePolicyImages.mockResolvedValue({ provider: 'Test' });
    hoisted.analyzePolicyText.mockResolvedValue({ provider: 'Test' });
    hoisted.inngestSend.mockResolvedValue({ ids: ['event-1'] });
    hoisted.upload.mockResolvedValue({ error: null });
    hoisted.returning.mockResolvedValue([{ id: 'policy-1' }]);
    hoisted.values.mockImplementation(() => ({
      returning: hoisted.returning,
    }));
    hoisted.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
      callback({
        insert: () => ({
          values: hoisted.values,
        }),
      })
    );
    hoisted.withTenantContext.mockImplementation(
      async (_context: unknown, callback: (tx: unknown) => unknown) =>
        callback({
          insert: () => ({
            values: hoisted.values,
          }),
        })
    );

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.test';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
    process.env.POLICY_ANALYSIS_TIMEOUT_MS = '';
  });

  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    const { POST } = await import('./route');
    const response = await POST(
      new Request('http://localhost/api/policies/analyze', {
        method: 'POST',
        headers: sameOriginWriteHeaders(MULTIPART),
      })
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'acceptance_required' });
    expect(hoisted.upload).not.toHaveBeenCalled();
    expect(hoisted.inngestSend).not.toHaveBeenCalled();
  });

  it('returns rate limit response directly', async () => {
    hoisted.enforceRateLimit.mockResolvedValue(
      new Response('Service unavailable', { status: 503 })
    );

    const { POST } = await import('./route');
    const req = {
      headers: sameOriginWriteHeaders(MULTIPART),
      formData: async () => new FormData(),
    };
    const res = await POST(req as unknown as NextRequest);
    expect(res).toBeDefined();
    expect(res!.status).toBe(503);
  }, 10000);

  it('refuses an agent before parsing or doing work and queues the same upload for its member owner', async () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x00]);
    const file = {
      name: 'image.png',
      type: '',
      size: pngHeader.length,
      arrayBuffer: async () => pngHeader.buffer,
    } as File;
    const formData = {
      get: (key: string) => (key === 'file' ? file : null),
    } as FormData;

    const req = {
      headers: sameOriginWriteHeaders(MULTIPART),
      formData: vi.fn().mockResolvedValue(formData),
    };

    const { POST } = await import('./route');
    hoisted.getSession.mockResolvedValueOnce({
      user: { id: 'user-1', role: 'agent', tenantId: 'tenant_mk' },
    });
    const refusal = await POST(req as unknown as NextRequest);
    expect(refusal.status).toBe(403);
    await expect(refusal.json()).resolves.toEqual({ error: 'Forbidden' });
    expect(req.formData).not.toHaveBeenCalled();
    expect(hoisted.upload).not.toHaveBeenCalled();
    expect(hoisted.withTenantContext).not.toHaveBeenCalled();
    expect(hoisted.values).not.toHaveBeenCalled();
    expect(hoisted.inngestSend).not.toHaveBeenCalled();

    const res = await POST(req as unknown as NextRequest);
    expect(res).toBeDefined();
    expect(res!.status).toBe(202);
    await expect(res!.json()).resolves.toEqual(
      expect.objectContaining({
        success: true,
        runId: expect.any(String),
        status: 'queued',
      })
    );
    expect(hoisted.analyzePolicyImages).not.toHaveBeenCalled();
    expect(hoisted.analyzePolicyText).not.toHaveBeenCalled();
    expect(hoisted.inngestSend).toHaveBeenCalledOnce();
    expect(hoisted.values).toHaveBeenCalledTimes(3);

    // The queue write runs under the authority minted from the authenticated session, not a
    // caller-built { tenantId, role } context.
    const { readTenantAuthority } = await import('@interdomestik/database/tenant-authority');
    const queueAuthority = hoisted.withTenantContext.mock.calls[0]?.[0];
    expect(readTenantAuthority(queueAuthority).tenantId).toBe('tenant_mk');
    expect(hoisted.inngestSend).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 'tenant_mk', userId: 'user-1' }),
      })
    );
  });

  it('returns 401 without queueing when the request has no session', async () => {
    hoisted.getSession.mockResolvedValue(null);

    const { POST } = await import('./route');
    const res = await POST({
      headers: sameOriginWriteHeaders(MULTIPART),
      formData: async () => new FormData(),
    } as unknown as NextRequest);

    expect(res!.status).toBe(401);
    expect(hoisted.withTenantContext).not.toHaveBeenCalled();
    expect(hoisted.inngestSend).not.toHaveBeenCalled();
  });
});
