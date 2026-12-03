import { sameOriginWriteHeaders, testWriteRefusals } from '@/test/session-write.test-support';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const hoisted = vi.hoisted(() => ({
  getSession: vi.fn(),
  requestDataDeletionCore: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: hoisted.getSession,
    },
  },
}));

vi.mock('./_core', () => ({
  requestDataDeletionCore: hoisted.requestDataDeletionCore,
}));

function request(body?: string, headers: HeadersInit = {}): NextRequest {
  return new NextRequest('http://localhost:3000/api/privacy/data-deletion', {
    method: 'POST',
    headers: sameOriginWriteHeaders('application/json', {
      'user-agent': ' privacy-agent ',
      'x-forwarded-for': ' 203.0.113.10, 198.51.100.7 ',
      ...headers,
    }),
    body,
  });
}

describe('POST /api/privacy/data-deletion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getSession.mockResolvedValue({
      user: { id: 'user-1', role: 'member', tenantId: 'tenant-1' },
    });
    hoisted.requestDataDeletionCore.mockResolvedValue({
      status: 202,
      body: { success: true, requestId: 'req-1', alreadyPending: false },
    });
  });

  testWriteRefusals({
    route: '/api/privacy/data-deletion',
    handle: POST,
    effects: [hoisted.requestDataDeletionCore],
    sessionLookupForUntypedBody: hoisted.getSession,
  });

  // Raw bytes preserve an empty stream across jsdom and Node's Request implementation.
  it.each([null, new Uint8Array(0)])(
    'accepts an empty request without a media type',
    async body => {
      const req = new NextRequest('http://localhost:3000/api/privacy/data-deletion', {
        method: 'POST',
        headers: sameOriginWriteHeaders(),
        body,
      });
      expect(req.headers.has('Content-Type')).toBe(false);
      expect(req.body === null).toBe(body === null);
      const response = await POST(req);
      expect(response.status).toBe(202);
      expect(hoisted.requestDataDeletionCore).toHaveBeenCalledWith(
        expect.objectContaining({ reason: undefined })
      );
    }
  );

  it('refuses a bodyless request without Origin before session lookup', async () => {
    const headers = sameOriginWriteHeaders();
    headers.delete('Origin');
    const req = new NextRequest('http://localhost:3000/api/privacy/data-deletion', {
      method: 'POST',
      headers,
    });
    expect((await POST(req)).status).toBe(403);
    expect(hoisted.getSession).not.toHaveBeenCalled();
    expect(hoisted.requestDataDeletionCore).not.toHaveBeenCalled();
  });

  it('refuses a denied origin before reading an untyped non-empty body', async () => {
    const headers = sameOriginWriteHeaders();
    headers.set('Origin', 'null');
    const req = new NextRequest('http://localhost:3000/api/privacy/data-deletion', {
      method: 'POST',
      headers,
      body: new TextEncoder().encode('{}'),
    });

    expect(req.headers.has('Content-Type')).toBe(false);
    expect((await POST(req)).status).toBe(403);
    expect(req.bodyUsed).toBe(false);
    expect(req.body?.locked).toBe(false);
    expect(hoisted.getSession).not.toHaveBeenCalled();
    expect(hoisted.requestDataDeletionCore).not.toHaveBeenCalled();
  });

  it('returns 401 before body parsing when unauthenticated', async () => {
    hoisted.getSession.mockResolvedValue(null);

    const response = await POST(request('{'));

    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ success: false, error: 'Unauthorized' });
    expect(hoisted.requestDataDeletionCore).not.toHaveBeenCalled();
  });

  it('returns 401 without acquiring a reader for an unauthenticated untyped stream', async () => {
    hoisted.getSession.mockResolvedValue(null);
    const req = new NextRequest('http://localhost:3000/api/privacy/data-deletion', {
      method: 'POST',
      headers: sameOriginWriteHeaders(),
      body: new TextEncoder().encode('{}'),
    });
    const body = req.body;
    if (!body) throw new Error('Expected a request body stream');
    const getReader = vi.spyOn(body, 'getReader');

    expect(req.headers.has('Content-Type')).toBe(false);
    const response = await POST(req);

    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ success: false, error: 'Unauthorized' });
    expect(hoisted.getSession).toHaveBeenCalledTimes(1);
    expect(getReader).not.toHaveBeenCalled();
    expect(req.bodyUsed).toBe(false);
    expect(hoisted.requestDataDeletionCore).not.toHaveBeenCalled();
  });

  it.each([
    ['authenticated malformed JSON', '{'],
    ['explicitly empty body', ''],
  ])('treats %s like an empty object', async (_label, body) => {
    const response = await POST(request(body));

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      success: true,
      requestId: 'req-1',
      alreadyPending: false,
    });
    expect(hoisted.requestDataDeletionCore).toHaveBeenCalledWith(
      expect.objectContaining({ reason: undefined })
    );
  });

  it('passes normalized metadata and reason to the core', async () => {
    const response = await POST(request('{"reason":" Delete me "}'));

    expect(response.status).toBe(202);
    expect(hoisted.requestDataDeletionCore).toHaveBeenCalledWith({
      userId: 'user-1',
      authority: expect.any(Object),
      actorRole: 'member',
      reason: ' Delete me ',
      ipAddress: '203.0.113.10',
      userAgent: 'privacy-agent',
    });
  });

  it('hands the core no authority for a session without a tenant', async () => {
    hoisted.getSession.mockResolvedValue({ user: { id: 'user-1', role: 'member' } });

    await POST(request('{}'));

    expect(hoisted.requestDataDeletionCore).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', authority: null })
    );
  });

  it('preserves already-pending 202 semantics from the core', async () => {
    hoisted.requestDataDeletionCore.mockResolvedValue({
      status: 202,
      body: {
        success: true,
        requestId: 'req-existing',
        alreadyPending: true,
        retryAfterDays: 12,
      },
    });

    const response = await POST(request('{}'));

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      success: true,
      requestId: 'req-existing',
      alreadyPending: true,
      retryAfterDays: 12,
    });
  });
});
