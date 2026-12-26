import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import {
  MULTIPART,
  sameOriginWriteHeaders,
  testWriteRefusals,
} from '@/test/session-write.test-support';
import { type NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { hoisted, policyRequest } from './route.test-support';

describe('POST /api/policies/analyze', () => {
  testWriteRefusals({
    route: '/api/policies/analyze',
    contentType: MULTIPART,
    handle: async request => (await import('./route')).POST(request),
    effects: [hoisted.getSession, hoisted.enforceRateLimit, hoisted.withTenantContext],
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

  it('preserves the rate limit refusal and retry information', async () => {
    const body = { error: 'Too Many Requests', limit: 5, remaining: 0, reset: 1_000 };
    hoisted.enforceRateLimit.mockResolvedValue(
      Response.json(body, { status: 429, headers: { 'Retry-After': '60' } })
    );

    const { POST } = await import('./route');
    const response = await POST(policyRequest());
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    await expect(response.json()).resolves.toEqual(body);
    expect(hoisted.upload).not.toHaveBeenCalled();
  });

  it.each([
    [null, 'No file provided'],
    [
      new File(['text'], 'text.txt', { type: 'text/plain' }),
      'Only PDF and image uploads are supported (PDF, JPEG, PNG, WebP)',
    ],
  ])('preserves the 400 response for invalid upload input', async (file, error) => {
    const { POST } = await import('./route');
    const response = await POST(policyRequest(file));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error });
    expect(hoisted.upload).not.toHaveBeenCalled();
  });

  it('preserves the 413 upload refusal', async () => {
    const file = new File(['policy'], 'policy.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: Number.MAX_SAFE_INTEGER });
    const { POST } = await import('./route');
    const response = await POST(policyRequest(file));
    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'File too large' });
    expect(hoisted.upload).not.toHaveBeenCalled();
  });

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
