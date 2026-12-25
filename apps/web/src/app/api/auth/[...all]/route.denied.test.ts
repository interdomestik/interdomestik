// @vitest-environment node
import '@/lib/auth/better-auth-local-mocks.test-support';
import { runMemberNumberSessionHook } from '@/lib/auth/member-number-session-hook';
import {
  cookieOf,
  localAuth,
  ORIGIN,
  PASSWORD,
  seedMember,
} from '@/lib/auth/better-auth-sqlite.test-support';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from './route';

// The mounted route on the real identity library with the app's providers and hooks, over a local
// store. The hook that runs after a session is created stands for "a session was opened".
vi.mock('@/lib/auth', async () => {
  const support = await import('@/lib/auth/better-auth-sqlite.test-support');
  return support.localAuth({ store: 'memory' });
});
vi.mock('@/lib/auth/tenant-lookup', () => ({
  lookupUserTenantByEmail: () => Promise.resolve('tenant_ks'),
}));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('@interdomestik/database', () => ({ appendAnonymousTenantAuditEvent: vi.fn() }));

const email = 'member@example.invalid';
const headers = { host: new URL(ORIGIN).host, origin: ORIGIN, 'x-tenant-id': 'tenant_ks' };
const signIn = (password: string) =>
  new Request(`${ORIGIN}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
const sessions = (cookie: string) =>
  new Request(`${ORIGIN}/api/auth/list-sessions`, { headers: { ...headers, cookie } });

beforeAll(async () => {
  const { auth } = await import('@/lib/auth');
  await seedMember(auth as unknown as ReturnType<typeof localAuth>['auth'], email);
});
beforeEach(() => void vi.mocked(runMemberNumberSessionHook).mockClear());

it('POST: the identity library refuses a wrong password and opens no session', async () => {
  const response = await POST(signIn('Wrong-Passw0rd!'));
  expect(response.status).toBe(401);
  expect(response.headers.has('set-cookie')).toBe(false);
  expect(runMemberNumberSessionHook).not.toHaveBeenCalled();
});

it('GET: the identity library refuses a forged session cookie', async () => {
  const response = await GET(sessions('better-auth.session_token=forged.signature'));
  expect(response.status).toBe(401);
  expect(await response.text()).not.toContain('token');
  expect(runMemberNumberSessionHook).not.toHaveBeenCalled();
});

it('opens a session for the right password and serves it to its cookie', async () => {
  const response = await POST(signIn(PASSWORD));
  expect(response.status).toBe(200);
  expect(runMemberNumberSessionHook).toHaveBeenCalledOnce();
  const listed = await GET(sessions(cookieOf(response)));
  expect(listed.status).toBe(200);
  expect(await listed.json()).toHaveLength(1);
});
