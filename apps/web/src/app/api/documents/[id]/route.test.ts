import { describe, expect, it, vi } from 'vitest';
import { hoisted, mockLegacyDocumentAccess, mockSelectChain } from './route.test-support';
import { GET } from './route';

function mockAuthenticatedMember(): void {
  hoisted.getSession.mockResolvedValue({
    user: { id: 'user-1', role: 'user', tenantId: 'tenant_mk' },
  });
}

describe('GET /api/documents/[id]', () => {
  it('returns the rate-limit response before querying documents or signing a URL', async () => {
    const refusal = new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    hoisted.enforceRateLimit.mockResolvedValueOnce(refusal);
    const request = new Request('http://localhost:3000/api/documents/doc-1');

    await expect(GET(request, { params: Promise.resolve({ id: 'doc-1' }) })).resolves.toBe(refusal);
    expect(hoisted.getSession).not.toHaveBeenCalled();
    expect(hoisted.dbSelect).not.toHaveBeenCalled();
    expect(hoisted.createSignedUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['no session', null],
    ['a session without a user', { session: { id: 'session-1' }, user: null }],
  ])('returns 401 when unauthenticated (%s)', async (_name, session) => {
    hoisted.getSession.mockResolvedValue(session);

    const request = new Request('http://localhost:3000/api/documents/doc-1');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-1' }) });
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data).toEqual({ error: 'Unauthorized' });
  });

  it('returns 404 when document missing', async () => {
    hoisted.getSession.mockResolvedValue({
      user: { id: 'user-1', role: 'user', tenantId: 'tenant_mk' },
    });
    mockSelectChain.where.mockResolvedValue([]);

    const request = new Request('http://localhost:3000/api/documents/doc-404');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-404' }) });
    const data = await response.json();

    expect(response.status).toBe(404);
    expect(data).toEqual({ error: 'Document not found' });
  });

  it('returns 403 and logs audit when forbidden', async () => {
    hoisted.getSession.mockResolvedValue({
      user: { id: 'user-1', role: 'user', tenantId: 'tenant_mk' },
    });
    mockSelectChain.where.mockResolvedValue([
      {
        doc: {
          id: 'doc-1',
          claimId: 'claim-1',
          bucket: 'claim-evidence',
          filePath: 'pii/tenants/tenant_mk/claims/claim-1/file.pdf',
          uploadedBy: 'someone-else',
          name: 'file.pdf',
          fileType: 'application/pdf',
          fileSize: 123,
        },
        claimOwnerId: 'owner-other',
      },
    ]);

    const request = new Request('http://localhost:3000/api/documents/doc-1');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-1' }) });
    const data = await response.json();

    expect(response.status).toBe(403);
    expect(data).toEqual({ error: 'Forbidden' });
    expect(hoisted.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.forbidden',
        entityType: 'claim_document',
        entityId: 'doc-1',
      })
    );
  });

  it('denies branch managers before signing or document reads and records the denial', async () => {
    hoisted.getSession.mockResolvedValue({
      user: { id: 'user-1', role: 'branch_manager', tenantId: 'tenant_mk' },
    });
    const response = await GET(new Request('http://localhost:3000/api/documents/doc-1'), {
      params: Promise.resolve({ id: 'doc-1' }),
    });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'Forbidden' });
    expect(hoisted.createSignedUrl).not.toHaveBeenCalled();
    expect(hoisted.dbSelect).not.toHaveBeenCalled();
    expect(hoisted.logAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'document.forbidden',
        entityId: 'doc-1',
        actorRole: 'branch_manager',
      })
    );
  });

  it('fails closed without recording issuance when storage signing fails', async () => {
    mockAuthenticatedMember();
    mockLegacyDocumentAccess();
    hoisted.createSignedUrl.mockResolvedValueOnce({
      data: null,
      error: new Error('signing unavailable'),
    });

    const request = new Request('http://localhost:3000/api/documents/doc-1');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-1' }) });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Failed to generate download URL' });
    expect(hoisted.logAuditEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'document.signed_url_issued' })
    );
  });

  it('returns 200 with signed url and logs audit when allowed', async () => {
    mockAuthenticatedMember();
    mockLegacyDocumentAccess('someone-else');

    const request = new Request('http://localhost:3000/api/documents/doc-1');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-1' }) });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store, max-age=0');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(data).toEqual({
      url: 'https://signed.example.com/file',
      name: 'file.pdf',
      type: 'application/pdf',
      size: 123,
      expiresIn: 300,
    });
    expect(hoisted.createSignedUrl).toHaveBeenCalledWith(
      'pii/tenants/tenant_mk/claims/claim-1/file.pdf',
      300,
      { download: 'file.pdf' }
    );

    expect(hoisted.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.signed_url_issued',
        entityType: 'claim_document',
        entityId: 'doc-1',
      })
    );
  });

  it('uses the authenticated download proxy only for deterministic local E2E storage', async () => {
    vi.stubEnv('INTERDOMESTIK_E2E_FAKE_STORAGE_SIGNING', '1');
    vi.stubEnv('INTERDOMESTIK_LOCAL_E2E', '1');
    vi.stubEnv('PLAYWRIGHT', '1');
    vi.stubEnv('INTERDOMESTIK_PRODUCTION', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    mockAuthenticatedMember();
    mockLegacyDocumentAccess();

    const request = new Request('http://localhost:3000/api/documents/doc-1');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-1' }) });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        url: '/api/documents/doc-1/download',
        delivery: 'authenticated-proxy',
      })
    );
    expect(hoisted.createSignedUrl).not.toHaveBeenCalled();
  });
});
