import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/auth/[...all]/route';
import { auth } from '@/lib/auth';

const state = vi.hoisted(() => ({
  after: [] as Array<() => Promise<void>>,
  lookup: vi.fn(),
  execute: vi.fn(),
  append: vi.fn(),
  origin: 'http://ida.localhost:3000',
}));
vi.mock('next/server', async load => ({
  ...(await load<typeof import('next/server')>()),
  after: (callback: () => Promise<void>) => state.after.push(callback),
}));
vi.mock('@/lib/auth/tenant-lookup', () => ({ lookupUserTenantByEmail: state.lookup }));
vi.mock('@interdomestik/database', () => ({ appendAnonymousTenantAuditEvent: state.append }));
vi.mock('@interdomestik/database/db', () => ({ dbAdmin: { execute: state.execute } }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/rate-limit-otp', () => ({ enforceOtpRateLimits: vi.fn() }));
vi.mock('@/lib/auth', async () => {
  const { betterAuth } = await import('better-auth');
  const { memoryAdapter } = await import('better-auth/adapters/memory');
  const { memberFencePlugin } = await import('./member-sign-in-fence');
  return {
    auth: betterAuth({
      baseURL: state.origin,
      secret: 'offline-fence-route-test-only-secret',
      database: memoryAdapter({ user: [], account: [], session: [], verification: [] }),
      plugins: [memberFencePlugin()],
      advanced: { disableOriginCheck: false, disableCSRFCheck: false },
      logger: { disabled: true },
      emailAndPassword: { enabled: true },
      rateLimit: { enabled: false },
    }),
  };
});

function submit(body: string, headers: Record<string, string> = {}) {
  return POST(
    new Request(state.origin + '/api/auth/sign-in/email', {
      method: 'POST',
      headers: {
        host: new URL(state.origin).host,
        origin: state.origin,
        'content-type': 'application/json',
        'x-tenant-id': 'tenant_ks',
        ...headers,
      },
      body,
    })
  );
}

async function attempt(email: string, body: Record<string, unknown>, form = false) {
  const response = form
    ? await submit(new URLSearchParams({ email, password: 'example' }).toString(), formHeaders)
    : await submit(JSON.stringify({ email, ...body }));
  expect(response.headers.has('set-cookie')).toBe(false);
  return { status: response.status, body: await response.json() };
}

const formHeaders = { 'content-type': 'application/x-www-form-urlencoded' };
const password = 'Synthetic-Fixture-Password1!';

describe('mounted password sign-in with an explicit tenant', () => {
  const local = 'local@example.com';
  const foreign = 'foreign@example.com';
  const free = 'unused@example.com';
  const fenced = 'fenced@example.com';
  const addresses = [local, free, foreign, fenced];
  beforeAll(async () => {
    state.execute.mockResolvedValue([{ closed: false }]);
    const create = (email: string) =>
      auth.api.signUpEmail({ body: { name: 'Fixture', email, password } });
    await create(local);
    await create(foreign);
    const { user } = await create(fenced);
    const dialect = new PgDialect();
    state.execute.mockImplementation((query: SQL) =>
      Promise.resolve([{ closed: dialect.sqlToQuery(query).params.includes(user.id) }])
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    state.after.length = 0;
    state.lookup.mockImplementation((email: string) => {
      if (email === free) return null;
      return email === foreign ? 'tenant_mk' : 'tenant_ks';
    });
  });

  it.each([{}, { password: 12 }, { password: 'example', rememberMe: 1 }])(
    'validates %j before any tenant lookup',
    async body => {
      const missing = await attempt(free, body);
      expect(missing).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
      expect(await attempt(foreign, body)).toEqual(missing);
      expect(state.lookup).not.toHaveBeenCalled();
      expect(state.after).toHaveLength(0);
    }
  );

  it('checks form credentials against the tenant before authentication', async () => {
    expect(await attempt(foreign, {}, true)).toEqual(await attempt(free, {}, true));
    expect(state.lookup).toHaveBeenCalledWith(foreign);
    expect(state.after).toHaveLength(1);
  });

  it.each([
    ['untrusted callback', 403, 'INVALID_CALLBACK_URL'],
    ['valid callback and wrong password', 401, 'INVALID_EMAIL_OR_PASSWORD'],
    ['text/plain', 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['malformed JSON', 400, 'BAD_REQUEST'],
    ['untrusted origin', 403, 'INVALID_ORIGIN'],
    ['cross-site form', 403, 'CROSS_SITE_NAVIGATION_LOGIN_BLOCKED'],
  ] as const)(
    'matches provider status and body across all four mailboxes for %s',
    async (kind, status, code) => {
      const results = await Promise.all(
        addresses.map(async email => {
          const callbackURL =
            kind === 'untrusted callback' ? 'https://untrusted.example/test' : '/member';
          const fields = { email, password: 'example', callbackURL };
          let body = JSON.stringify(fields);
          const headers: Record<string, string> = {};
          if (kind === 'malformed JSON') body = body.slice(0, -1);
          if (kind === 'text/plain') headers['content-type'] = kind;
          if (kind === 'untrusted origin') headers.origin = 'https://untrusted.example';
          if (kind === 'cross-site form') {
            body = new URLSearchParams(fields).toString();
            Object.assign(headers, formHeaders, {
              'sec-fetch-site': 'cross-site',
              'sec-fetch-mode': 'navigate',
            });
          }
          const response = await submit(body, headers);
          expect(response.headers.has('set-cookie')).toBe(false);
          return { status: response.status, body: await response.text() };
        })
      );
      const [control] = results;
      expect(control?.status).toBe(status);
      expect(control?.body).toContain(code);
      expect(results).toEqual(addresses.map(() => control));
      if (status === 400 || status === 415) expect(state.lookup).not.toHaveBeenCalled();
    }
  );

  it('isolates a valid foreign password denial from concurrent allowed and fenced logins', async () => {
    const login = (email: string) => submit(JSON.stringify({ email, password }));
    const [ordinary, denied, closed] = await Promise.all([
      login(local),
      login(foreign),
      login(fenced),
    ]);
    expect(ordinary.status).toBe(200);
    expect(ordinary.headers.has('set-cookie')).toBe(true);
    expect(denied.status).toBe(401);
    expect(closed.status).toBe(401);
    expect(denied.headers.has('set-cookie')).toBe(false);
    expect(closed.headers.has('set-cookie')).toBe(false);
    expect(await closed.text()).toEqual(await denied.text());
  });

  it('defers the mismatch audit until after the provider-equivalent denial', async () => {
    const body = { password: 'example' };
    const missing = await attempt(free, body);
    expect(missing.status).toBe(401);
    expect(await attempt(foreign, body)).toEqual(missing);
    expect(state.append).not.toHaveBeenCalled();
    expect(state.after).toHaveLength(1);
    await state.after[0]!();
    expect(state.append).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'auth.signin_denied_wrong_tenant',
        tenantId: 'tenant_ks',
      })
    );
  });
});
