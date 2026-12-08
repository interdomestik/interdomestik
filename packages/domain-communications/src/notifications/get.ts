import { notificationPreviewRestrictions, notifications } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, desc, eq, getTableColumns } from 'drizzle-orm';

import type { Session } from '../types';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { inboxAudienceCondition } from './audience';

export async function getNotificationsCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
  limit?: number;
}) {
  const { session, authority, limit = 20 } = params;

  const user = session?.user;
  if (!user?.id) {
    throw new Error('Not authenticated');
  }

  if (!authority) {
    throw new Error('Not authenticated');
  }

  const { tenantId, principal } = readTenantAuthority(authority);
  // Staff-only notices follow the role the reader holds now (the authority's principal), not the
  // role held when the row was written; an authority without a principal sees no staff notice.
  const audience = inboxAudienceCondition(principal?.role);
  return withTenantAuthority(authority, tx =>
    tx
      .select({
        ...getTableColumns(notifications),
        previewRestricted: notificationPreviewRestrictions.restricted,
      })
      .from(notifications)
      .leftJoin(
        notificationPreviewRestrictions,
        and(
          eq(notificationPreviewRestrictions.tenantId, notifications.tenantId),
          eq(notificationPreviewRestrictions.notificationId, notifications.id)
        )
      )
      .where(
        withTenant(
          tenantId,
          notifications.tenantId,
          and(eq(notifications.userId, user.id), audience)
        )
      )
      .orderBy(desc(notifications.createdAt))
      .limit(limit)
  );
}
