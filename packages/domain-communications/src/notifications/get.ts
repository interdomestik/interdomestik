import { notificationPreviewRestrictions, notifications } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, desc, eq, getTableColumns } from 'drizzle-orm';

import type { Session } from '../types';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { inboxAudienceCondition } from './audience';
import { readInboxOwner } from './inbox-owner';

export async function getNotificationsCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
  limit?: number;
}) {
  const { session, authority, limit = 20 } = params;

  const owner = readInboxOwner(session, authority);
  // Staff-only notices follow the role the reader holds now, not the role held when the row was
  // written.
  const audience = inboxAudienceCondition(owner.role);
  return withTenantAuthority(owner.authority, tx =>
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
          owner.tenantId,
          notifications.tenantId,
          and(eq(notifications.userId, owner.userId), audience)
        )
      )
      .orderBy(desc(notifications.createdAt))
      .limit(limit)
  );
}
