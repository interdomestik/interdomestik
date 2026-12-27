import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { runtime } from '../../../../../../packages/database/test/runtime-grants-fixture';
import type { World } from './wp18-action-world.fixture';

/** The app's tenant login is the restricted role, with forced RLS and no identity table access. */
export async function attestRestrictedLogin(world: World) {
  const { withPrincipalTenantContext } = await import('@interdomestik/database/free-start-drafts');
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  const { sql } = await import('drizzle-orm');
  const authority = mintTestTenantAuthority('tenant_ks', {
    purpose: 'session',
    userId: world.ks.actorId('staff'),
    role: 'staff',
  });
  const [login] = await withPrincipalTenantContext(authority, tx =>
    tx.execute<{ session: string; current: string }>(
      sql`select session_user::text as session, current_user::text as current`
    )
  );
  expect({ ...login }).toEqual({ session: runtime, current: runtime });
  const [role] =
    await world.db`select rolsuper, rolbypassrls, rolinherit from pg_roles where rolname=${runtime}`;
  expect({ ...role }).toEqual({ rolsuper: false, rolbypassrls: false, rolinherit: false });
  const forced =
    await world.db`select relname from pg_class where relrowsecurity and relforcerowsecurity
    and relname = any(${[
      'membership_import_assignments',
      'membership_import_lists',
      'membership_import_rows',
      'membership_import_receipts',
      'sponsor_contract_year_seats',
      'sponsor_contract_years',
      'membership_prior_paid_list_revisions',
    ]})`;
  expect(forced).toHaveLength(7);
  const [identity] = await world.db`select
    has_table_privilege(${runtime}, 'public.session', 'SELECT') as session,
    has_table_privilege(${runtime}, 'public.tenants', 'SELECT') as tenants`;
  expect({ ...identity }).toEqual({ session: false, tenants: false });
}

/** The delegated decider rejects one list through Billing; S2b has no decision action. */
export async function rejectList(world: World, listId: string) {
  const { executeImport } =
    await import('../../../../../../packages/domain-membership-billing/src/member-import/commands.server');
  const { fixtureEvidence } =
    await import('../../../../../../packages/domain-membership-billing/src/member-import/fixture.server');
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  const { fixture } = world.ks;
  const [{ digest }] =
    await world.db`select digest from membership_import_lists where id=${listId}`;
  const live = () =>
    Promise.resolve({ tenantId: fixture.tenant, tenantActive: true, sessionActive: true });
  const decision = await executeImport(
    mintTestTenantAuthority(fixture.tenant, {
      purpose: 'session',
      userId: world.ks.actorId('decider'),
      role: 'tenant_admin',
    }),
    fixtureEvidence(fixture, live),
    {
      operation: 'decide',
      entity: fixture.entities[0].id,
      key: randomUUID(),
      listId,
      digest,
      choice: 'rejected',
      reason: 'proof_invalid',
    }
  );
  expect(decision).toMatchObject({ ok: true, lists: [{ listId, current: 'rejected' }] });
}
