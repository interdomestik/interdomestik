import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { drizzle } from 'drizzle-orm/postgres-js';
import { withDisposableClient } from '../../../../../../../packages/database/src/disposable-client';
import {
  officeActorContext,
  withOfficeTenants,
  type AddPendingVerificationAttempts,
  type OfficeActorFactory,
  type OfficeTenant,
} from './branch-dashboard-rls.office-fixture';

const officeActor: OfficeActorFactory = (tenant, role, branchId) => {
  const actor = officeActorContext(tenant, role, branchId);
  const authority = mintTestTenantAuthority(tenant.tenantId, {
    userId: actor.id,
    role: actor.role,
    branchId: actor.branchId,
  });
  return { ...actor, authority };
};

export function withOfficeFixture(
  adminUrl: URL,
  token: string,
  verify: (
    tenants: readonly [OfficeTenant, OfficeTenant],
    inactiveTenant: string,
    actor: OfficeActorFactory,
    addPendingAttempts: AddPendingVerificationAttempts
  ) => Promise<void>
) {
  return withDisposableClient(adminUrl.href, { applicationName: 'wp16_office_fixture' }, client =>
    withOfficeTenants(drizzle(client), token, (tenants, inactiveTenant, addPendingAttempts) =>
      verify(tenants, inactiveTenant, officeActor, addPendingAttempts)
    )
  );
}
