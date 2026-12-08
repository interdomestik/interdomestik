import { notifications } from '@interdomestik/database/schema';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
import { notInArray, type SQL } from 'drizzle-orm';

/**
 * Inbox types written only to staff-side recipients. Each row carries a claim number or title and
 * a `/staff/claims/{id}` link about someone else's case. The stored row records no audience, so
 * visibility is decided by the reader's current role (an account can lose its staff role after the
 * row was written). Every writer of these types names its type through this list; a new
 * staff-only type is added here, or members who once held a staff role keep seeing it.
 */
export const STAFF_ONLY_NOTIFICATION_TYPES = [
  'staff_claim_submitted',
  'staff_member_message',
  'claim_assigned',
  'sla_warning',
] as const;

export type StaffOnlyNotificationType = (typeof STAFF_ONLY_NOTIFICATION_TYPES)[number];

/**
 * The inbox rows the reader may see or change, by the role the reader holds now: undefined (no
 * further condition) for a staff-side role, otherwise every type except the staff-only ones.
 * The role must come from the current session or authority, never from the stored row.
 */
export function inboxAudienceCondition(currentRole: string | null | undefined): SQL | undefined {
  if (isStaffOrHigher(currentRole)) return undefined;
  return notInArray(notifications.type, [...STAFF_ONLY_NOTIFICATION_TYPES]);
}
