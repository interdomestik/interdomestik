import { withTenantContext } from '@interdomestik/database';
import { notifications } from '@interdomestik/database/schema';
import { ensureTenantId } from '@interdomestik/shared-auth';
import { and, eq } from 'drizzle-orm';

import type { Session } from '../types';
import { inboxAudienceCondition } from './audience';

export async function markAsReadCore(params: { session: Session | null; notificationId: string }) {
  const { session, notificationId } = params;

  if (!session?.user?.id) {
    throw new Error('Not authenticated');
  }

  const tenantId = ensureTenantId(session);
  const userId = session.user.id;
  const userRole = session.user.role;
  const updatedNotifications = await withTenantContext({ tenantId, role: userRole }, tx =>
    tx
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.tenantId, tenantId),
          eq(notifications.id, notificationId),
          eq(notifications.userId, userId),
          inboxAudienceCondition(userRole)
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

export async function markAllAsReadCore(params: { session: Session | null }) {
  const { session } = params;

  if (!session?.user?.id) {
    throw new Error('Not authenticated');
  }

  const tenantId = ensureTenantId(session);
  const userId = session.user.id;
  const userRole = session.user.role;
  await withTenantContext({ tenantId, role: userRole }, tx =>
    tx
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.tenantId, tenantId),
          eq(notifications.userId, userId),
          eq(notifications.isRead, false),
          inboxAudienceCondition(userRole)
        )
      )
  );

  return { success: true } as const;
}
