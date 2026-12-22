// @vitest-environment node
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  activeTenant: vi.fn(),
  posture: vi.fn(),
  open: vi.fn(),
  openReview: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@interdomestik/database', () => ({ readActiveTenantId: mocks.activeTenant }));
vi.mock('@interdomestik/database/db', () => ({ assertRlsConnectionRoleReady: mocks.posture }));
vi.mock('@interdomestik/domain-membership-billing/member-import/portal', () => ({
  openStaffImportPortal: mocks.open,
  openImportReviewPortal: mocks.openReview,
}));

import {
  isSyntheticImportRuntime,
  openImportReviews,
  openStaffImports,
} from './synthetic-context.server';

const url = (user: string, database = 'interdomestik_test', port = 5432) =>
  `postgresql://${user}:synthetic-test-password@127.0.0.1:${port}/${database}`;
const ENV = {
  INTERDOMESTIK_LOCAL_E2E: '1',
  PLAYWRIGHT: '1',
  REQUIRE_RLS_INTEGRATION: '1',
  DATABASE_URL: url('setup'),
  DATABASE_URL_RLS: url('interdomestik_e2e_runtime'),
};
const authority = mintTestTenantAuthority('tenant_ks', {
  purpose: 'session',
  userId: 'staff-1',
  role: 'staff',
});
const requestHeaders = new Headers({ cookie: 'session=1' });
const context = { authority, requestHeaders };
const fresh = (user = {}, session = {}) => ({
  user: { id: 'staff-1', role: 'staff', tenantId: 'tenant_ks', ...user },
  session: {
    id: 'session-1',
    userId: 'staff-1',
    expiresAt: new Date(Date.now() + 60_000),
    ...session,
  },
});
const portal = { list: vi.fn() };

beforeEach(() => {
  vi.resetAllMocks();
  for (const name of [
    'VERCEL',
    'VERCEL_ENV',
    'SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_URL',
    'INTERDOMESTIK_DEPLOY_ENV',
  ])
    vi.stubEnv(name, undefined);
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
  mocks.getSession.mockResolvedValue(fresh());
  mocks.activeTenant.mockResolvedValue('tenant_ks');
  mocks.open.mockReturnValue(portal);
});
afterEach(() => vi.unstubAllEnvs());

describe('synthetic import runtime', () => {
  it('needs local E2E and one disposable database behind a restricted login', () => {
    expect(isSyntheticImportRuntime(ENV)).toBe(true);
    const identity = url('interdomestik_wp18_identity_0123456789ab');
    expect(isSyntheticImportRuntime({ ...ENV, DATABASE_URL: identity })).toBe(true);
    for (const patch of [
      { INTERDOMESTIK_LOCAL_E2E: undefined },
      { PLAYWRIGHT: undefined },
      { REQUIRE_RLS_INTEGRATION: undefined },
      { DATABASE_URL_RLS: undefined },
      { DATABASE_URL_RLS: url('setup') },
      { DATABASE_URL_RLS: url('interdomestik_wp18_identity_0123456789ab') },
      { DATABASE_URL_RLS: url('interdomestik_e2e_runtime', 'other') },
      { DATABASE_URL_RLS: url('interdomestik_e2e_runtime', 'interdomestik_test', 5433) },
      { DATABASE_URL: ENV.DATABASE_URL.replace('127.0.0.1', 'db.example.test') },
      { VERCEL_ENV: 'production' },
      { INTERDOMESTIK_PRODUCTION: '1' },
      { INTERDOMESTIK_DEPLOY_ENV: 'staging' },
    ])
      expect(isSyntheticImportRuntime({ ...ENV, ...patch }), JSON.stringify(patch)).toBe(false);
  });

  it('reads no session and opens no portal in any other runtime', async () => {
    vi.stubEnv('INTERDOMESTIK_LOCAL_E2E', undefined);
    expect(await openStaffImports(context)).toBe('unavailable');
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it('stops when the tenant connection cannot prove its posture', async () => {
    mocks.posture.mockRejectedValue(new Error('role can bypass RLS'));
    await expect(openStaffImports(context)).rejects.toThrow('bypass');
    expect(mocks.open).not.toHaveBeenCalled();
  });
});

describe('fresh session and tenant liveness', () => {
  it('reads without cookie cache or refresh and binds the portal to that session', async () => {
    expect(await openStaffImports(context)).toBe(portal);
    expect(mocks.getSession).toHaveBeenCalledWith({
      headers: requestHeaders,
      query: { disableCookieCache: true, disableRefresh: true },
    });
    const [{ session, live }] = mocks.open.mock.calls[0];
    expect(session).toBe('session-1');
    expect(await live(authority)).toEqual({
      tenantId: 'tenant_ks',
      tenantActive: true,
      sessionActive: true,
    });
    mocks.getSession.mockResolvedValue(fresh({}, { id: 'session-2' }));
    expect(await live(authority)).toMatchObject({ sessionActive: false });
    mocks.activeTenant.mockResolvedValue(null);
    expect(await live(authority)).toMatchObject({ tenantActive: false });
    mocks.getSession.mockResolvedValue(null);
    expect(await live(authority)).toBeNull();
  });

  it.each<[string, () => unknown]>([
    ['no session', () => null],
    ['another user', () => fresh({ id: 'staff-2' })],
    ['a session of another user', () => fresh({}, { userId: 'staff-2' })],
    ['a changed role', () => fresh({ role: 'agent' })],
    ['a home tenant other than the admitted access tenant', () => fresh({ tenantId: 'tenant_mk' })],
    ['an expired session', () => fresh({}, { expiresAt: new Date(Date.now() - 1) })],
  ])('refuses %s', async (_name, read) => {
    mocks.getSession.mockResolvedValue(read());
    expect(await openStaffImports(context)).toBe('forbidden');
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it('opens the review portal under the same runtime, session and tenant checks', async () => {
    mocks.openReview.mockReturnValue(portal);
    expect(await openImportReviews(context)).toBe(portal);
    expect(mocks.openReview.mock.calls[0][0]).toMatchObject({ authority, session: 'session-1' });
    expect(mocks.open).not.toHaveBeenCalled();
    mocks.openReview.mockClear();
    mocks.getSession.mockResolvedValueOnce(fresh({ role: 'agent' }));
    expect(await openImportReviews(context)).toBe('forbidden');
    mocks.activeTenant.mockResolvedValueOnce(null);
    expect(await openImportReviews(context)).toBe('forbidden');
    vi.stubEnv('INTERDOMESTIK_LOCAL_E2E', undefined);
    expect(await openImportReviews(context)).toBe('unavailable');
    expect(mocks.openReview).not.toHaveBeenCalled();
  });

  it('refuses an inactive tenant and reports an unregistered fixture tenant as unavailable', async () => {
    mocks.activeTenant.mockResolvedValueOnce(null);
    expect(await openStaffImports(context)).toBe('forbidden');
    mocks.open.mockReturnValue(null);
    expect(await openStaffImports(context)).toBe('unavailable');
  });

  it('opens no portal when either identity read is refused by the database', async () => {
    const refused = Object.assign(new Error('permission denied'), { code: '42501' });
    mocks.getSession.mockRejectedValueOnce(refused);
    await expect(openStaffImports(context)).rejects.toThrow('permission denied');
    mocks.activeTenant.mockRejectedValueOnce(refused);
    await expect(openStaffImports(context)).rejects.toThrow('permission denied');
    expect(mocks.open).not.toHaveBeenCalled();
  });
});
