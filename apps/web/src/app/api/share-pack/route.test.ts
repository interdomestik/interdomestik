import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { sameOriginWriteHeaders, testWriteRefusals } from '@/test/session-write.test-support';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './route';

const hoisted = vi.hoisted(() => ({
  createSharePack: vi.fn(),
  getSharePack: vi.fn(),
  getSession: vi.fn(),
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  headers: vi.fn(),
  logAuditEvent: vi.fn(),
}));

vi.mock('@/features/share-pack/share-pack.service', () => ({
  createSharePack: hoisted.createSharePack,
  getSharePack: hoisted.getSharePack,
  logAuditEvent: hoisted.logAuditEvent,
}));

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: hoisted.getSession,
    },
  },
}));

vi.mock('next/headers', () => ({
  headers: hoisted.headers,
}));

vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: hoisted.enforceRateLimit,
}));

type SharePackPostRequest = Parameters<typeof POST>[0];

const defaultSharePackBody = { documentIds: ['doc-1', 'doc-2'] };

function sharePackRequest(body?: unknown): SharePackPostRequest {
  return new Request('http://localhost:3000/api/share-pack', {
    method: 'POST',
    headers: sameOriginWriteHeaders('application/json', {
      'user-agent': 'vitest-agent',
      'x-forwarded-for': '127.0.0.1',
    }),
    body: JSON.stringify(body ?? defaultSharePackBody),
  }) as SharePackPostRequest;
}

function session(user?: { id?: string; role?: string; tenantId?: string | null }) {
  const baseUser = {
    id: 'user-1',
    role: 'member',
    tenantId: 'tenant-1',
  };

  return {
    user: user ? { ...baseUser, ...user } : baseUser,
  };
}

async function expectJson(response: Response, status: number, body: Record<string, unknown>) {
  expect(response.status).toBe(status);
  await expect(response.json()).resolves.toEqual(body);
}

describe('GET /api/share-pack', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a private generic refusal without recording access to an unavailable pack', async () => {
    hoisted.getSharePack.mockResolvedValueOnce(null);

    const response = await GET(
      new Request('http://localhost:3000/api/share-pack?token=test-token')
    );

    await expectJson(response, 404, { error: 'Pack not found, expired, or revoked' });
    expect(response.headers.get('cache-control')).toBe('private, no-store, max-age=0');
    expect(hoisted.getSharePack).toHaveBeenCalledExactlyOnceWith({ token: 'test-token' });
    expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
  });
});

describe('POST /api/share-pack', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.headers.mockResolvedValue(new Headers());
    hoisted.createSharePack.mockResolvedValue({
      packId: 'pack-1',
      token: 'share-token',
      expiresAt: new Date('2026-04-25T12:00:00.000Z'),
    });
    hoisted.logAuditEvent.mockResolvedValue(undefined);
  });

  testWriteRefusals({
    route: '/api/share-pack',
    handle: POST,
    effects: [
      hoisted.getSession,
      hoisted.enforceRateLimit,
      hoisted.createSharePack,
      hoisted.logAuditEvent,
    ],
  });

  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    hoisted.getSession.mockResolvedValue(session());
    const response = await POST(sharePackRequest());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'acceptance_required' });
    expect(hoisted.createSharePack).not.toHaveBeenCalled();
    expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when unauthenticated', async () => {
    hoisted.getSession.mockResolvedValue(null);

    const response = await POST(sharePackRequest());

    await expectJson(response, 401, { error: 'UNAUTHORIZED' });
    expect(hoisted.createSharePack).not.toHaveBeenCalled();
    expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when the session has no user payload', async () => {
    hoisted.getSession.mockResolvedValue({});

    const response = await POST(sharePackRequest());

    await expectJson(response, 401, { error: 'UNAUTHORIZED' });
    expect(hoisted.createSharePack).not.toHaveBeenCalled();
    expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
  });

  it.each([null, undefined, ''])(
    'returns 401 when tenant identity is missing or malformed (%s)',
    async tenantId => {
      hoisted.getSession.mockResolvedValue(session({ tenantId }));

      const response = await POST(sharePackRequest());

      await expectJson(response, 401, { error: 'UNAUTHORIZED' });
      expect(hoisted.createSharePack).not.toHaveBeenCalled();
      expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
    }
  );

  it('returns 400 when document IDs are missing', async () => {
    hoisted.getSession.mockResolvedValue(session());

    const response = await POST(sharePackRequest({ documentIds: [] }));

    await expectJson(response, 400, { error: 'IDs required' });
    expect(hoisted.createSharePack).not.toHaveBeenCalled();
    expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
  });

  it('returns 403 when the share-pack service rejects document IDs', async () => {
    hoisted.getSession.mockResolvedValue(session());
    hoisted.createSharePack.mockRejectedValue(new Error('Invalid IDs'));

    const response = await POST(sharePackRequest({ documentIds: ['doc-other-tenant'] }));

    await expectJson(response, 403, { error: 'Invalid IDs' });
    expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
  });

  it.each([[['doc-1']], [['doc-1', 'doc-1']], [['doc-1', 'foreign-doc']]])(
    'refuses agent creation for %j before eligibility, regardless of supplied identity',
    async documentIds => {
      hoisted.getSession.mockResolvedValue(session({ role: 'agent' }));
      const response = await POST(
        sharePackRequest({
          documentIds,
          actor: { id: 'staff-1', role: 'staff' },
          tenantId: 'other-tenant',
        })
      );

      await expectJson(response, 403, { error: 'Invalid IDs' });
      expect(hoisted.createSharePack).not.toHaveBeenCalled();
      expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
    }
  );

  it('keeps a foreign document refusal under session authority despite supplied identity', async () => {
    hoisted.getSession.mockResolvedValue(session());
    hoisted.createSharePack.mockRejectedValue(new Error('Invalid IDs'));
    const response = await POST(
      sharePackRequest({
        documentIds: ['doc-other-tenant'],
        tenantId: 'tenant-2',
        actor: { id: 'user-2', role: 'admin' },
      })
    );

    await expectJson(response, 403, { error: 'Invalid IDs' });
    expect(hoisted.createSharePack).toHaveBeenCalledExactlyOnceWith({
      documentIds: ['doc-other-tenant'],
      actor: { id: 'user-1', branchId: null, role: 'member' },
      authority: expect.any(Object),
    });
    expect(readTenantAuthority(hoisted.createSharePack.mock.calls[0][0].authority).tenantId).toBe(
      'tenant-1'
    );
    expect(hoisted.logAuditEvent).not.toHaveBeenCalled();
  });

  it('creates a tenant-scoped share pack for an authorized session', async () => {
    hoisted.getSession.mockResolvedValue(session());

    const response = await POST(sharePackRequest());

    await expectJson(response, 200, {
      packId: 'pack-1',
      token: 'share-token',
      expiresAt: new Date('2026-04-25T12:00:00.000Z').getTime(),
      validUntil: '2026-04-25T12:00:00.000Z',
    });
    expect(hoisted.createSharePack).toHaveBeenCalledWith({
      authority: expect.any(Object),
      actor: { id: 'user-1', branchId: null, role: 'member' },
      documentIds: ['doc-1', 'doc-2'],
    });
    expect(hoisted.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        ids: ['doc-1', 'doc-2'],
        accessedBy: 'user-1',
        shareToken: 'share-token',
        ipAddress: '127.0.0.1',
        userAgent: 'vitest-agent',
      })
    );
    // The pack and its audit run under one session authority for the session tenant.
    const authority = hoisted.createSharePack.mock.calls[0]?.[0].authority;
    expect(hoisted.logAuditEvent.mock.calls[0]?.[0].authority).toBe(authority);
    expect(readTenantAuthority(authority).tenantId).toBe('tenant-1');
  });

  it.each([
    ['more ids than one pack may hold', Array.from({ length: 51 }, (_v, i) => `doc-${i}`)],
    ['an oversized id', ['d'.repeat(65)]],
    ['an empty id', ['']],
  ])('rejects %s before any authorization read', async (_label, documentIds) => {
    hoisted.getSession.mockResolvedValue(session());

    const response = await POST(sharePackRequest({ documentIds }));

    expect(response.status).toBe(400);
    expect(hoisted.createSharePack).not.toHaveBeenCalled();
  });
});
