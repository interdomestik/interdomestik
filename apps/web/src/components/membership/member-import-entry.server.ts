import 'server-only';

import { releaseClass } from '@/lib/runtime-environment';
import { ensureTenantId, type Role, type SessionWithTenant } from '@interdomestik/shared-auth';

/** Shared eligibility for the synthetic import pages and their navigation links. */
export async function hasMemberImportEntry(
  user: NonNullable<SessionWithTenant>['user'],
  admitted: Role
): Promise<boolean> {
  const tenant = user?.tenantId;
  if (
    user?.role !== admitted ||
    !tenant?.trim() ||
    releaseClass() !== 'local-e2e' ||
    ensureTenantId({ user }) !== tenant
  )
    return false;
  const { isSyntheticImportRuntime } =
    await import('@/actions/member-import/synthetic-context.server');
  if (!isSyntheticImportRuntime()) return false;
  const { hasRegisteredMemberImportFixture } =
    await import('@interdomestik/domain-membership-billing/member-import/portal');
  return hasRegisteredMemberImportFixture(tenant);
}
