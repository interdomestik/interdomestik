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
export function readInboxOwner(session: Session | null, authority: TenantAuthority | null) {
  const sessionUserId = session?.user?.id;
  if (!sessionUserId || !authority) throw new Error('Not authenticated');
  const { tenantId, principal } = readTenantAuthority(authority);
  if (!principal || principal.userId !== sessionUserId) throw new Error('Not authenticated');
  return { authority, tenantId, userId: principal.userId, role: principal.role };
}
