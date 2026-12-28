import { isAdmin } from '@/lib/roles.core';
import { canManagePlatformSettings } from '@/features/admin/access/admin-capabilities';

export type UserNavLinks = Readonly<{
  /** The signed-in user's own account page, which holds the profile form. */
  profileHref: string;
  /** Platform settings require a super admin; other users keep their own account settings. */
  settingsHref: string;
}>;

/** Each portal admits its own account page; the member settings page admits every other role. */
function ownSettingsHref(role: string | null | undefined): string {
  if (isAdmin(role)) return '/admin/account';
  switch (role) {
    case 'agent':
      return '/agent/settings';
    case 'staff':
    case 'branch_manager':
      return '/staff/settings';
    default:
      return '/member/settings';
  }
}

/** Where the portal's logo leads for this role. */
export function resolvePortalHome(role: string | null | undefined): string {
  if (isAdmin(role)) return '/admin';
  return role === 'agent' ? '/agent' : '/member';
}

export type UserNavDestinations = UserNavLinks &
  Readonly<{
    /** The admin pages, for an admin role or an admin grant. */
    adminHref?: string;
    /** The agent's members, for the agent role. */
    agentHref?: string;
  }>;

/**
 * Every place the person's menu leads to, whichever portal shows it. A person can be admitted to a
 * portal by an extra grant, so the portal alone does not tell the role. It decides no right.
 */
export function resolveUserNavDestinations(
  role: string | null | undefined,
  adminAccess: boolean
): UserNavDestinations {
  return {
    ...resolveUserNavLinks(role, adminAccess),
    adminHref: isAdmin(role) || adminAccess ? '/admin/overview' : undefined,
    agentHref: role === 'agent' ? '/agent/members' : undefined,
  };
}

/** Resolves the user menu's profile and settings destinations for the signed-in role. */
export function resolveUserNavLinks(
  role: string | null | undefined,
  _adminAccess: boolean
): UserNavLinks {
  const profileHref = ownSettingsHref(role);
  const settingsHref = canManagePlatformSettings(role) ? '/admin/settings' : profileHref;
  return { profileHref, settingsHref };
}
