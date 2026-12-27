// @vitest-environment node
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET } from './route';

const getSession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession } } }));

const request = new Request(
  'http://localhost/api/account-tab?tenantId=foreign&role=admin&id=other',
  {
    headers: { 'x-tenant-id': 'foreign', 'x-user-id': 'other', 'x-role': 'admin' },
  }
);

beforeEach(() => {
  getSession.mockReset();
  vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-account-tab-key');
});
afterEach(() => vi.unstubAllEnvs());

it('returns empty 401 for forged identity without a session', async () => {
  getSession.mockResolvedValue(null);
  const result = await GET(request);
  expect(result.status).toBe(401);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(await result.text()).toBe('');
});

it.each(['member', 'agent', 'staff', 'admin', 'branch_manager'])(
  'returns only the fresh session viewer for %s despite request identity',
  async role => {
    const user = { id: 'signed-in', tenantId: 'own-tenant', role, email: 'fixture@example.test' };
    getSession.mockResolvedValue({ user, session: { userId: user.id, token: 'fixture-token' } });
    const result = await GET(request);
    expect(getSession).toHaveBeenCalledExactlyOnceWith({
      headers: request.headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toContain('no-store');
    expect(result.headers.has('set-cookie')).toBe(false);
    expect(await result.json()).toEqual({ viewer: accountTabViewer(user) });
  }
);

it('distinguishes session failure from sign-out without exposing details', async () => {
  getSession.mockRejectedValue(new Error('session backend disconnected'));
  const result = await GET(request);
  expect(result.status).toBe(503);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(await result.text()).toBe('');
});
