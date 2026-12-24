'use server';

export type { MessageWithSender } from './messages/types';

import { isAdmin } from '@/lib/roles.core';
import { revalidatePath } from 'next/cache';
import { getActionContext } from './messages/context';
import { getMessagesForClaimCore } from './messages/get';
import { markMessagesAsReadCore } from './messages/mark-read';
import { sendMessageCore } from './messages/send';
import type { MessageWithSender } from './messages/types';

/**
 * Get messages for a claim.
 * - Members can only see non-internal messages.
 * - Staff/Admins can see all messages including internal notes.
 */
export async function getMessagesForClaim(claimId: string): Promise<{
  success: boolean;
  messages?: MessageWithSender[];
  canAcknowledge?: boolean;
  error?: string;
}> {
  const { session, authority, failure } = await getActionContext();
  if (failure?.code === 'acceptance_required')
    return { success: false as const, error: failure.code };
  return getMessagesForClaimCore({ session, authority, claimId });
}

/**
 * Send a message on a claim.
 * - Members can send regular messages.
 * - Staff can send both regular and internal messages.
 * - A resent `clientMessageId` returns the stored message instead of sending it twice.
 */
export async function sendMessage(
  claimId: string,
  content: string,
  isInternal: boolean = false,
  clientMessageId?: string
): Promise<{
  success: boolean;
  message?: import('./messages/types').MessageWithSender;
  error?: string;
}> {
  const { requestHeaders, session, authority, failure } = await getActionContext();
  if (failure?.code === 'acceptance_required')
    return { success: false as const, error: failure.code };
  return sendMessageCore({
    session,
    authority,
    requestHeaders,
    claimId,
    content,
    isInternal,
    clientMessageId,
  });
}

/**
 * Mark messages as read.
 * An administrator's user list counts unread messages, so going back to it must read it again.
 * The menu loads that list in full ahead of time; `refresh` would keep that copy.
 */
export async function markMessagesAsRead(
  messageIds: string[]
): Promise<{ success: boolean; error?: string }> {
  const { session, authority, requestHeaders, failure } = await getActionContext();
  if (failure?.code === 'acceptance_required')
    return { success: false as const, error: failure.code };
  const result = await markMessagesAsReadCore({ session, authority, messageIds, requestHeaders });
  if (result.success && isAdmin(session?.user.role))
    revalidatePath('/[locale]/admin/users', 'page');
  return result;
}
