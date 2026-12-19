import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(),
  handlerPOST: vi.fn(),
  appendAnonymousTenantAuditEvent: vi.fn(),
  lookupUserTenantByEmail: vi.fn(),
}));

vi.mock('@interdomestik/database', () => ({
  appendAnonymousTenantAuditEvent: hoisted.appendAnonymousTenantAuditEvent,
}));
vi.mock('@/lib/audit.core', () => ({
  extractRequestMetadata: (headers: Headers) => ({
    ip: headers.get('x-forwarded-for') ?? undefined,
    userAgent: headers.get('user-agent') ?? undefined,
  }),
}));
vi.mock('@/lib/auth', () => ({ auth: {} }));
vi.mock('@/lib/auth/tenant-lookup', () => ({
  lookupUserTenantByEmail: hoisted.lookupUserTenantByEmail,
}));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: hoisted.enforceRateLimit }));
vi.mock('better-auth/next-js', () => ({
  toNextJsHandler: () => ({ GET: vi.fn(), POST: hoisted.handlerPOST }),
}));

import { POST } from './route';

function signInRequest(tenantId: string, cookieTenantId = 'tenant_ks'): Request {
  return new Request('http://interdomestik.localhost:3000/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      host: 'interdomestik.localhost:3000',
      'content-type': 'application/json',
      cookie: `tenantId=${cookieTenantId}`,
    },
    body: JSON.stringify({
      additionalData: { tenantId },
      email: 'admin.mk@plan070.example.invalid',
      password: 'not-used-in-route-test',
    }),
  });
}

describe('POST /api/auth/[...all] sign-in on the one door', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.enforceRateLimit.mockResolvedValue(null);
    hoisted.handlerPOST.mockResolvedValue(new Response('ok', { status: 200 }));
    hoisted.lookupUserTenantByEmail.mockResolvedValue('tenant_mk');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the validated door booking tenant hint before delegating to better-auth', async () => {
    const res = await POST(signInRequest('tenant_mk'));

    expect(res.status).toBe(200);
    expect(hoisted.handlerPOST).toHaveBeenCalledTimes(1);
    expect(hoisted.enforceRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        keySuffix: expect.stringMatching(/^neutral:email_hash:[a-f0-9]{20}$/),
        name: 'api/auth/sign-in/email:identity',
      })
    );
  });

  it('rejects invalid door booking tenant hints before better-auth runs', async () => {
    const res = await POST(signInRequest('evil_tenant', 'tenant_mk'));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      code: 'WRONG_TENANT_CONTEXT',
      message: 'Wrong tenant context',
    });
    expect(hoisted.handlerPOST).not.toHaveBeenCalled();
  });

  function productionSignIn(host: string): Request {
    return new Request(`https://${host}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { host, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'member.ks@interdomestik.test', password: 'not-used' }),
    });
  }

  it('delegates a production sign-in on the apex door to better-auth', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'production');

    const res = await POST(productionSignIn('interdomestik.com'));

    expect(res.status).toBe(200);
    expect(hoisted.handlerPOST).toHaveBeenCalledTimes(1);
  });

  it.each(['www.interdomestik.com', 'ida.interdomestik.com', 'interdomestik-web.vercel.app'])(
    'refuses a production sign-in on %s before better-auth runs',
    async host => {
      vi.stubEnv('VERCEL', '1');
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VERCEL_URL', host);
      vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', 'tenant_ks');

      const res = await POST(productionSignIn(host));

      expect(res.status).toBe(421);
      expect(hoisted.handlerPOST).not.toHaveBeenCalled();
    }
  );

  it('refuses an alias sign-in without consulting DEFAULT_PUBLIC_TENANT_ID', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', '');

    // Off the door no default tenant is consulted: the request is refused before Better Auth.
    const res = await POST(productionSignIn('www.interdomestik.com'));
    expect(res.status).toBe(421);
    expect(hoisted.handlerPOST).not.toHaveBeenCalled();
  });
});
