import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import type { TenantTransaction } from '../src/tenant';
import type { TenantAuthority } from '../src/tenant-authority';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import { observedPair } from './pool-proof.fixture';
import { runtimeRole } from './wp11-notification-deliveries-rls.fixture';

export async function withOutcomeRuntime<T>(
  tenant: string,
  work: (tx: TenantTransaction) => Promise<T>,
  authority: TenantAuthority = mintTestTenantAuthority(tenant)
) {
  const { withTenantAuthority } = await import('../src/tenant-authority-context');
  await observedPair();
  return withTenantAuthority(authority, async tx => {
    const [posture] =
      await tx.execute(sql`select current_user as role, rolsuper or rolbypassrls as bypass
      from pg_roles where rolname = current_user`);
    assert.deepEqual(posture, { role: runtimeRole, bypass: false });
    return work(tx);
  });
}
