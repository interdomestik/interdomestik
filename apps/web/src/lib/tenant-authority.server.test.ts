import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getSession: vi.fn(),
  getCachedSession: vi.fn(),
}));

vi.mock('./auth', () => ({ auth: { api: { getSession: hoisted.getSession } } }));
vi.mock('./auth.server', () => ({ getCachedSession: hoisted.getCachedSession }));

import {
  authorizeReadOnlySessionTenant,
  authorizeSessionTenant,
  authorizeSessionUserTenant,
} from './tenant-authority.server';

const session = {
  user: {
    id: 'user-1',
    role: 'branch_manager',
    tenantId: 'tenant-home',
    accessTenantId: 'tenant-access',
    branchId: 'branch-1',
    agentId: null,
  },
};

describe('authorizeSessionTenant', () => {
  beforeEach(() => {
    hoisted.getSession.mockReset();
    hoisted.getCachedSession.mockReset();
  });

  it('returns null for an unauthenticated request', async () => {
    hoisted.getCachedSession.mockResolvedValue(null);
    await expect(authorizeSessionTenant()).resolves.toBeNull();
    hoisted.getCachedSession.mockResolvedValue({ user: null });
    await expect(authorizeSessionTenant()).resolves.toBeNull();
  });

  it('throws MissingTenantError for an authenticated session without a tenant', async () => {
    hoisted.getCachedSession.mockResolvedValue({ user: { id: 'user-1', role: 'member' } });
    await expect(authorizeSessionTenant()).rejects.toMatchObject({ name: 'MissingTenantError' });
  });

  it('mints the session access tenant and principal, and nothing a caller supplies', async () => {
    hoisted.getCachedSession.mockResolvedValue(session);
    const authorized = await authorizeSessionTenant();
    expect(authorized?.session).toBe(session);
    expect(readTenantAuthority(authorized!.authority)).toMatchObject({
      tenantId: 'tenant-access',
      accessTenantId: 'tenant-access',
      purpose: 'session',
      principal: { userId: 'user-1', role: 'branch_manager', branchId: 'branch-1', agentId: null },
    });
    expect(Object.isFrozen(authorized)).toBe(true);
  });

  it('authenticates the headers a request wrapper already read', async () => {
    const requestHeaders = new Headers({ cookie: 'session=abc' });
    hoisted.getSession.mockResolvedValue(session);
    const authorized = await authorizeSessionTenant(requestHeaders);
    expect(hoisted.getSession).toHaveBeenCalledWith({ headers: requestHeaders });
    expect(hoisted.getCachedSession).not.toHaveBeenCalled();
    expect(readTenantAuthority(authorized!.authority).tenantId).toBe('tenant-access');
  });

  it('gives each request its own authority', async () => {
    hoisted.getCachedSession.mockResolvedValue(session);
    const first = await authorizeSessionTenant();
    const second = await authorizeSessionTenant();
    expect(first!.authority).not.toBe(second!.authority);
  });
});

// Two functions mint for a request session. The read-only one must refuse and grant exactly what the
// ordinary one does, so each case runs both on the same session.
describe('authorizeReadOnlySessionTenant', () => {
  const requestHeaders = new Headers({ cookie: 'session=abc' });
  beforeEach(() => {
    hoisted.getSession.mockReset();
    hoisted.getCachedSession.mockReset();
  });

  it('reads the session of the given headers without renewing it', async () => {
    hoisted.getSession.mockResolvedValue(session);
    await authorizeReadOnlySessionTenant(requestHeaders);
    expect(hoisted.getSession.mock.calls).toEqual([
      [{ headers: requestHeaders, query: { disableRefresh: true } }],
    ]);
    expect(hoisted.getCachedSession).not.toHaveBeenCalled();
  });

  it.each([
    ['no session', null],
    ['a session without a user', { user: null }],
  ])('grants nothing for %s, like the ordinary read', async (_name, found) => {
    hoisted.getSession.mockResolvedValue(found);
    await expect(authorizeReadOnlySessionTenant(requestHeaders)).resolves.toBeNull();
    await expect(authorizeSessionTenant(requestHeaders)).resolves.toBeNull();
  });

  it('refuses a session without a tenant, like the ordinary read', async () => {
    hoisted.getSession.mockResolvedValue({ user: { id: 'user-1', role: 'member' } });
    const refused = { name: 'MissingTenantError', code: 'MISSING_TENANT' };
    await expect(authorizeReadOnlySessionTenant(requestHeaders)).rejects.toMatchObject(refused);
    await expect(authorizeSessionTenant(requestHeaders)).rejects.toMatchObject(refused);
  });

  it.each([
    ['a full principal', session],
    ['a home tenant only', { user: { id: 'user-2', tenantId: 'tenant-home' } }],
    ['an agent', { user: { ...session.user, role: 'agent', branchId: null, agentId: 'agent-1' } }],
  ])('grants the same authority as the ordinary read: %s', async (_name, found) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    onTestFinished(() => clock.mockRestore());
    hoisted.getSession.mockResolvedValue(found);
    const readOnly = await authorizeReadOnlySessionTenant(requestHeaders);
    const ordinary = await authorizeSessionTenant(requestHeaders);
    expect(readOnly?.session).toBe(found);
    expect(Object.isFrozen(readOnly)).toBe(true);
    expect(readTenantAuthority(readOnly!.authority)).toEqual(
      readTenantAuthority(ordinary!.authority)
    );
  });
});

describe('authorizeSessionUserTenant', () => {
  beforeEach(() => {
    hoisted.getCachedSession.mockReset();
  });

  it("returns the session authority only for the session's own user", async () => {
    hoisted.getCachedSession.mockResolvedValue(session);
    const authority = await authorizeSessionUserTenant('user-1');
    expect(readTenantAuthority(authority!).principal?.userId).toBe('user-1');
    await expect(authorizeSessionUserTenant('user-2')).resolves.toBeNull();
  });

  it('returns null for an unauthenticated request or a session without a tenant', async () => {
    hoisted.getCachedSession.mockResolvedValue(null);
    await expect(authorizeSessionUserTenant('user-1')).resolves.toBeNull();
    hoisted.getCachedSession.mockResolvedValue({ user: { id: 'user-1', role: 'member' } });
    await expect(authorizeSessionUserTenant('user-1')).resolves.toBeNull();
  });

  it('propagates session failures other than a missing tenant', async () => {
    hoisted.getCachedSession.mockRejectedValue(new Error('session store down'));
    await expect(authorizeSessionUserTenant('user-1')).rejects.toThrow('session store down');
  });
});
