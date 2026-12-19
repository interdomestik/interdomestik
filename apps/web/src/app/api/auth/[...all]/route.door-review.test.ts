import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hoisted } from './route.test-support';
import { GET, POST } from './route';

// Review round 1 (Gemini, 2026-12-19): every reported bypass, through the real auth route.
const PROD = { VERCEL: '1', VERCEL_ENV: 'production', DEFAULT_PUBLIC_TENANT_ID: 'tenant_ks' };

function stubEnv(env: Readonly<Record<string, string>>): void {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

function post(path: string, headers: Record<string, string>, body: unknown): Request {
  const host = headers.host ?? 'interdomestik.com';
  return new Request(`https://${host.split(',')[0]}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

const SIGN_IN = { email: 'member.ks@interdomestik.test', password: 'not-used' };
const SIGN_UP = {
  email: 'synthetic@example.test',
  name: 'Synthetic',
  password: 'synthetic-password-for-route-test',
  onboarding: { tenant: 'tenant_ks', mode: 'deferred' },
};

describe('auth route: one strict door for every entry (review round 1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.enforceRateLimit.mockResolvedValue(null);
    hoisted.handlerPOST.mockResolvedValue(new Response('ok', { status: 200 }));
    hoisted.handlerGET.mockResolvedValue(new Response('ok', { status: 200 }));
    hoisted.publicIntakeOpen.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('admits password sign-in on the production door', async () => {
    stubEnv(PROD);
    const res = await POST(post('/api/auth/sign-in/email', { host: 'interdomestik.com' }, SIGN_IN));

    expect(res.status).toBe(200);
    expect(hoisted.handlerPOST).toHaveBeenCalledTimes(1);
  });

  it.each<Record<string, string>>([
    { host: 'interdomestik-web.vercel.app' },
    { host: 'interdomestik-pr-7.vercel.app' },
    { host: 'localhost:3000' },
    { host: '127.0.0.1.nip.io:3000' },
    { host: 'ida.evil.test' },
    { host: 'al.staging.interdomestik.com' },
    { host: 'interdomestik.com:9999' },
    { host: 'interdomestik.com.' },
    { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com, evil.test' },
    { host: 'evil.test', 'x-forwarded-host': 'interdomestik.com' },
  ])('refuses production password sign-in without legacy fallback: %o', async headers => {
    stubEnv(PROD);
    const res = await POST(post('/api/auth/sign-in/email', headers, SIGN_IN));

    expect(res.status).toBe(401);
    expect(hoisted.handlerPOST).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { host: 'ks.interdomestik.com', 'x-forwarded-host': 'interdomestik.com, ks.interdomestik.com' },
    { host: 'www.interdomestik.com', 'x-forwarded-host': 'interdomestik.com' },
    { host: 'interdomestik.com:9999' },
    { host: 'interdomestik-web.vercel.app', 'x-forwarded-host': 'interdomestik.com' },
  ])('refuses production sign-up off the door: %o', async headers => {
    stubEnv(PROD);
    const res = await POST(post('/api/auth/sign-up/email', headers, SIGN_UP));

    expect(res.status).toBe(401);
    expect(hoisted.handlerPOST).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com, evil.test' },
    { host: 'interdomestik-web.vercel.app' },
    { host: 'interdomestik.com:443' },
  ])('refuses the production OTP send off the door: %o', async headers => {
    stubEnv(PROD);
    const res = await POST(
      post(
        '/api/auth/email-otp/send-verification-otp',
        { origin: 'https://interdomestik.com', ...headers },
        { email: 'member@example.test', type: 'sign-in' }
      )
    );

    expect(res.status).toBe(400);
    expect(hoisted.handlerPOST).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { IDA_HOST: 'ida.localhost:3000' },
    { IDA_HOST: 'ida.localhost:3000', NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3000' },
    { NEUTRAL_DOOR_HOST: 'https://interdomestik.localhost:3000' },
  ])(
    'fails closed on /api/auth with 503 no-store while the door config is invalid: %o',
    async env => {
      stubEnv(env);
      const signIn = await POST(
        post('/api/auth/sign-in/email', { host: 'interdomestik.localhost:3000' }, SIGN_IN)
      );
      const session = await GET(
        new Request('http://interdomestik.localhost:3000/api/auth/get-session', {
          headers: { host: 'interdomestik.localhost:3000' },
        })
      );

      for (const res of [signIn, session]) {
        expect(res.status).toBe(503);
        expect(res.headers.get('cache-control')).toBe('no-store');
      }
      expect(hoisted.handlerPOST).not.toHaveBeenCalled();
      expect(hoisted.handlerGET).not.toHaveBeenCalled();
    }
  );

  it('admits only the configured local door port', async () => {
    stubEnv({ NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3271' });
    const other = await POST(
      post('/api/auth/sign-in/email', { host: 'interdomestik.localhost:3000' }, SIGN_IN)
    );
    expect(other.status).toBe(401);

    const door = await POST(
      post('/api/auth/sign-in/email', { host: 'interdomestik.localhost:3271' }, SIGN_IN)
    );
    expect(door.status).toBe(200);
    expect(hoisted.handlerPOST).toHaveBeenCalledTimes(1);
  });
});
