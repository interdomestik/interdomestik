import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

import type { Session } from '../types';

/**
 * The inbox owner for a read or an acknowledgement. The tenant, the owner and the role that admits
 * staff-only notices all come from the request authority, whose principal must be the session
 * user; otherwise nothing is read or changed.
 */
export type InboxOwner = Readonly<{
  contactScope: boolean;
  authority: TenantAuthority;
  tenantId: string;
  userId: string;
  role: string | null;
}>;

export function readInboxOwner(
  session: Session | null,
  authority: TenantAuthority | null
): InboxOwner {
  const sessionUserId = session?.user?.id;
  if (!sessionUserId || !authority) throw new Error('Not authenticated');
  const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
  // A missing principal never equals the (non-empty) session user id.
  if (principal?.userId !== sessionUserId) throw new Error('Not authenticated');
  return {
    authority,
    tenantId,
    userId: principal.userId,
    role: principal.role,
    contactScope: purpose === 'session' && tenantId === accessTenantId,
  };
}
