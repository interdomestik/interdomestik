import 'server-only';

import { hasMemberImportEntry } from '@/components/membership/member-import-entry.server';
import { hasEffectivePortalAccess } from '@/server/auth/effective-portal-access';
import { ROLES } from '@interdomestik/shared-auth';
import {
  ADMIN_USER_ROLES,
  canReadAdminAnalytics,
  type AdminNavigationCapabilities,
} from './admin-capabilities';

type NavigationSession =
  | (NonNullable<Parameters<typeof hasEffectivePortalAccess>[0]> & {
      user?: { branchId?: string | null } | null;
    })
  | null;

/** Use the people route's tenant-grant resolver before serializing navigation capabilities. */
export async function resolveAdminNavigationCapabilities(
  session: NavigationSession
): Promise<AdminNavigationCapabilities> {
  const canAccessUsers = await hasEffectivePortalAccess(session, ADMIN_USER_ROLES).catch(
    () => false
  );
  const reviews = await hasMemberImportEntry(session?.user?.role, ROLES.tenant_admin);
  return {
    canAccessUsers,
    canReadAnalytics: canReadAdminAnalytics(
      session?.user?.role,
      session?.user?.branchId,
      canAccessUsers
    ),
    ...(reviews && { canReviewMemberImports: true }),
  };
}
