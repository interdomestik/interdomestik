import { notifications } from '@interdomestik/database/schema';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
import { and, eq, inArray, isNotNull, like, not, or, type SQL } from 'drizzle-orm';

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
  'information_request_answered',
] as const;

export type StaffOnlyNotificationType = (typeof STAFF_ONLY_NOTIFICATION_TYPES)[number];

/**
 * `sla_warning` is shared: staff SLA warnings link into the staff workspace, while the seasonal
 * campaign (strategies/seasonal.ts) writes member and agent reminders with the same type and a
 * `/dashboard` link. Only `sla_warning` rows whose link starts with this prefix are staff-only;
 * staff writers of `sla_warning` build their link from it.
 */
export const STAFF_NOTICE_URL_PREFIX = '/staff/';

function staffOnlyNotice(): SQL {
  // isNotNull keeps a link-less row a definite non-match, so NOT (...) never turns NULL and drops it.
  return or(
    inArray(notifications.type, [...STAFF_ONLY_NOTIFICATION_TYPES]),
    and(
      eq(notifications.type, 'sla_warning'),
      isNotNull(notifications.actionUrl),
      like(notifications.actionUrl, `${STAFF_NOTICE_URL_PREFIX}%`)
    )
  )!;
}

/**
 * The inbox rows the reader may see or change, by the role the reader holds now: undefined (no
 * further condition) for a staff-side role, otherwise every row except the staff-only ones.
 * The role must come from the current session or authority, never from the stored row.
 */
export function inboxAudienceCondition(currentRole: string | null | undefined): SQL | undefined {
  if (isStaffOrHigher(currentRole)) return undefined;
  return not(staffOnlyNotice());
}
