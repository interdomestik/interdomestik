import { notifications } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { and, eq } from 'drizzle-orm';

import type { Session } from '../types';
import { inboxAudienceCondition } from './audience';
import { readInboxOwner } from './inbox-owner';

export async function markAsReadCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
  notificationId: string;
}) {
  const { notificationId } = params;
  const owner = readInboxOwner(params.session, params.authority);
  const updatedNotifications = await withTenantAuthority(owner.authority, tx =>
    tx
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.tenantId, owner.tenantId),
          eq(notifications.id, notificationId),
          eq(notifications.userId, owner.userId),
          inboxAudienceCondition(owner.role)
        )
      )
      .returning({ id: notifications.id })
  );

  const updatedNotification = updatedNotifications[0];
  if (!updatedNotification) {
    return { success: false, error: 'Notification not found' } as const;
  }

  return { success: true, notificationId: updatedNotification.id } as const;
}

export async function markAllAsReadCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
}) {
  const owner = readInboxOwner(params.session, params.authority);
  await withTenantAuthority(owner.authority, tx =>
    tx
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.tenantId, owner.tenantId),
          eq(notifications.userId, owner.userId),
          eq(notifications.isRead, false),
          inboxAudienceCondition(owner.role)
        )
      )
  );

  return { success: true } as const;
}
