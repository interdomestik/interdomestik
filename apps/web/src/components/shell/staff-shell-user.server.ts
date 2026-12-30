import 'server-only';

import { hasMemberImportEntry } from '@/components/membership/member-import-entry.server';
import { ROLES } from '@interdomestik/shared-auth';
import { toClientShellUser, type ClientShellUser } from './client-shell-user';

/** The client-safe staff user, with the one server fact that the staff navigation needs. */
export type StaffShellUser = ClientShellUser & Readonly<{ memberImportEntry?: boolean }>;

export async function toStaffShellUser(
  user: Parameters<typeof toClientShellUser>[0]
): Promise<StaffShellUser> {
  const shellUser = toClientShellUser(user);
  const memberImportEntry = await hasMemberImportEntry(
    {
      role: shellUser.role,
      tenantId: typeof user.tenantId === 'string' ? user.tenantId : null,
      accessTenantId: typeof user.accessTenantId === 'string' ? user.accessTenantId : null,
    },
    ROLES.staff
  );
  return { ...shellUser, memberImportEntry };
}
