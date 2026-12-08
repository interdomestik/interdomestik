'use server';

import { revalidatePath } from 'next/cache';

import { getActionContext, getAuthorizedActionContext } from './notifications/context';
import { getNotificationsCore } from './notifications/get';
import { markAllAsReadCore, markAsReadCore } from './notifications/mark-read';

function isUnauthorizedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const message = 'message' in error ? String((error as { message?: unknown }).message ?? '') : '';
  return /not authenticated|unauthorized/i.test(message);
}

/**
 * Get the current user's notifications
 */
export async function getNotifications(limit = 20) {
  const { session, authority } = await getAuthorizedActionContext();
  return getNotificationsCore({ session, authority, limit });
}

/**
 * Mark a notification as read
 */
export async function markAsRead(notificationId: string) {
  const { session, authority, requestHeaders } = await getActionContext();
  let result;
  try {
    result = await markAsReadCore({ session, authority, notificationId, requestHeaders });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return { success: false, error: 'Unauthorized' } as const;
    }
    throw error;
  }
  revalidatePath('/dashboard');
  return result;
}

/**
 * Mark all notifications as read for current user
 */
export async function markAllAsRead() {
  const { session, authority } = await getActionContext();
  let result;
  try {
    result = await markAllAsReadCore({ session, authority });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return { success: false, error: 'Unauthorized' } as const;
    }
    throw error;
  }
  revalidatePath('/dashboard');
  return result;
}
