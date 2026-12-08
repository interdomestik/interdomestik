import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { notifications } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { and, eq } from 'drizzle-orm';

import type { Session } from '../types';
import { inboxAudienceCondition } from './audience';
import { contactRequestInboxCondition, requiresContactPrincipal } from './contact-audience';
import { readInboxOwner } from './inbox-owner';

export async function markAsReadCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
  notificationId: string;
}) {
  const { notificationId } = params;
  const owner = readInboxOwner(params.session, params.authority);
  const update = (tx: TenantTransaction) =>
    tx
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.tenantId, owner.tenantId),
          eq(notifications.id, notificationId),
          eq(notifications.userId, owner.userId),
          inboxAudienceCondition(owner.role),
          contactRequestInboxCondition(tx, owner)
        )
      )
      .returning({ id: notifications.id });
  const updatedNotifications = await (requiresContactPrincipal(owner)
    ? withPrincipalTenantContext(owner.authority, tx => update(tx))
    : withTenantAuthority(owner.authority, tx => update(tx)));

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
  const update = (tx: TenantTransaction) =>
    tx
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.tenantId, owner.tenantId),
          eq(notifications.userId, owner.userId),
          eq(notifications.isRead, false),
          inboxAudienceCondition(owner.role),
          contactRequestInboxCondition(tx, owner)
        )
      );
  if (requiresContactPrincipal(owner)) {
    await withPrincipalTenantContext(owner.authority, tx => update(tx));
  } else {
    await withTenantAuthority(owner.authority, tx => update(tx));
  }

  return { success: true } as const;
}
