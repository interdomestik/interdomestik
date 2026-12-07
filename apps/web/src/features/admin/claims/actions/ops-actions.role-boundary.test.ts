import { describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ROLES,
  ENTRYPOINTS,
  FORBIDDEN_USERS,
  SAFE_FAILURE,
  expectNoResourceAccess,
  expectOpsTenantContext,
  mocks,
  signIn,
  tenant,
  useTenantTx,
} from './ops-actions-test-setup.spec';
import { claims } from '@interdomestik/database/schema';
import { and, eq } from 'drizzle-orm';
import { sqlOf } from './ops-assignment.test-fixture';

describe.each(ENTRYPOINTS)('%s exercised-role admission', (name, invoke) => {
  it('denies a missing session before any resource access', async () => {
    mocks.getSession.mockResolvedValue(null);

    await expect(invoke()).resolves.toEqual({ success: false, error: 'Unauthorized' });
    expectNoResourceAccess();
  });

  it.each(FORBIDDEN_USERS)('denies %s before any resource access', async (_label, user) => {
    signIn(user);

    await expect(invoke()).resolves.toEqual({ success: false, error: 'Unauthorized' });
    expect(mocks.getSession).toHaveBeenCalledTimes(1);
    expectNoResourceAccess();
  });

  it.each(ADMIN_ROLES)('admits %s through exactly one tenant transaction', async role => {
    signIn({ role });

    await expect(invoke()).resolves.toEqual({ success: true });
    expect(mocks.withTenantContext).toHaveBeenCalledTimes(1);
    expect(mocks.withTenantContext).toHaveBeenCalledWith(expect.anything(), expect.any(Function));
    expectOpsTenantContext(name, mocks.withTenantContext.mock.calls[0][0], {
      tenantId: 'tenant-mk',
      role,
    });
    expect(mocks.directDb).not.toHaveBeenCalled();
    expect(mocks.revalidatePath.mock.calls).toEqual([
      ['/en/admin/claims/claim-1', 'page'],
      ['/en/admin/claims', 'page'],
    ]);
  });

  it('selects the trusted access tenant when it diverges from the home tenant', async () => {
    signIn({ role: 'tenant_admin', tenantId: 'tenant-mk', accessTenantId: 'tenant-ks' });

    await invoke();

    expectOpsTenantContext(name, mocks.withTenantContext.mock.calls[0][0], {
      tenantId: 'tenant-ks',
      role: 'tenant_admin',
    });
  });

  it('denies a claim the home-anchored writer predicate cannot see, without effects', async () => {
    // Missing, foreign-tenant, explicit-foreign-access and access-only transferred rows all
    // resolve to "not found" here; the restricted Postgres fixture must prove each separately.
    useTenantTx({ claim: null, lockedRows: 0 });
    signIn({ role: 'admin' });

    await expect(invoke()).resolves.toEqual({
      success: false,
      error: 'Claim not found or access denied',
    });
    expect(tenant.effects.filter(effect => effect.kind === 'insert')).toEqual([]);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('refuses when the access-tenant read misses after the claim lock succeeds', async () => {
    useTenantTx({ claim: null });
    signIn({ role: 'tenant_admin', tenantId: 'tenant-mk', accessTenantId: 'tenant-ks' });

    await expect(invoke()).resolves.toEqual({
      success: false,
      error: 'Claim not found or access denied',
    });

    expect(mocks.withTenantContext).toHaveBeenCalledTimes(1);
    expectOpsTenantContext(name, mocks.withTenantContext.mock.calls[0][0], {
      tenantId: 'tenant-ks',
      role: 'tenant_admin',
    });
    const expected = sqlOf(and(eq(claims.id, 'claim-1'), eq(claims.tenantId, 'tenant-ks')));
    expect(tenant.claimConditions.lock.map(sqlOf)).toEqual([expected]);
    expect(tenant.claimConditions.read.map(sqlOf)).toEqual([expected]);
    expect(tenant.effects.map(effect => effect.kind)).toEqual(['lock:update', 'read:claim']);
    expect(mocks.directDb).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('fails closed with a sanitized error when the session has no tenant', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    signIn({ role: 'admin', tenantId: null });

    await expect(invoke()).resolves.toEqual(SAFE_FAILURE);
    expectNoResourceAccess();
    consoleError.mockRestore();
  });
});
