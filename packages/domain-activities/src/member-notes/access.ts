import { and, eq, user, type TenantTransaction } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
  type TenantAuthorityDescriptor,
} from '@interdomestik/database/tenant-authority';
import { ROLES } from '@interdomestik/shared-auth';
import { ensureTenantId, type SessionWithTenant } from '@interdomestik/shared-auth/session';

import { isMemberSelfRole, principalActorOf } from '../access';

// Who may read and write member notes (R-16: the rule lives here, not in the entry points).
// Deny by default: only the roles named below pass, and each check runs before any read.

export type MemberNoteSession = {
  user: {
    id: string;
    role?: string | null;
    tenantId?: string | null;
    accessTenantId?: string | null;
  };
};

export type MemberNoteActor = Readonly<{ tenantId: string; userId: string; role: string }>;

function descriptorOf(authority: TenantAuthority): TenantAuthorityDescriptor | null {
  try {
    return readTenantAuthority(authority);
  } catch {
    // An unknown or expired authority is no authority.
    return null;
  }
}

function effectiveTenantOf(session: MemberNoteSession): string | null {
  try {
    return ensureTenantId(session as SessionWithTenant);
  } catch {
    return null;
  }
}

/**
 * The actor of a member-note command: the authority's principal, bound to the session it was
 * minted from. Refused (null) unless the authority is a session authority whose tenant and access
 * tenant equal the session's effective tenant, and whose principal names the session's user with
 * exactly the session's role (a padded session role is refused).
 */
export function memberNoteActorOf(
  session: MemberNoteSession,
  authority: TenantAuthority
): MemberNoteActor | null {
  const descriptor = descriptorOf(authority);
  if (descriptor?.purpose !== 'session') return null;
  const sessionTenant = effectiveTenantOf(session);
  if (
    !sessionTenant ||
    sessionTenant !== descriptor.tenantId ||
    sessionTenant !== descriptor.accessTenantId
  ) {
    return null;
  }
  // The principal binding is the activities rule, over the descriptor read once above.
  const actor = principalActorOf(session, descriptor);
  return actor ? Object.freeze(actor) : null;
}

/** The office-only note scope (owner R-37, 2026-12-10). */
export function memberNoteScope(role: string): 'tenant' | 'denied' {
  return role === ROLES.staff || role === ROLES.admin ? 'tenant' : 'denied';
}

/** Lock the same-tenant member before operating on their notes. */
export async function canActOnMemberNotes(
  tx: TenantTransaction,
  actor: MemberNoteActor,
  memberId: string
): Promise<boolean> {
  if (memberNoteScope(actor.role) === 'denied') return false;

  const [target] = await tx
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(and(eq(user.id, memberId), eq(user.tenantId, actor.tenantId)))
    .for('share');
  // A note is about a member account: `member`, or `user`, the legacy default member role.
  return Boolean(target && isMemberSelfRole(target.role));
}
