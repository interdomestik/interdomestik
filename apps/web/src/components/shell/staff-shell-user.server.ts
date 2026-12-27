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
  const memberImportEntry = await hasMemberImportEntry(shellUser.role, ROLES.staff);
  return { ...shellUser, memberImportEntry };
}
