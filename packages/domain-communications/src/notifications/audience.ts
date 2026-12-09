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

/**
 * Reader-side classification of inbox types that are about a member's own claim (`/member/claims/{id}`
 * links, claim titles and numbers in the copy). Claim access is the member's alone: attribution to
 * an agent never grants it (owner R-37, 2026-12-08), so an account that held `member` and is now
 * `agent` must not keep reading these. The stored row records no audience, so visibility follows
 * the reader's current role. The writers name their type and link as literals (claim-owner.ts,
 * notify.ts), not through this list: when a new claim-bearing notice type or link is added there,
 * extend this classification too, or former members now holding the agent role keep seeing it.
 */
export const MEMBER_CLAIM_NOTIFICATION_TYPES = [
  'claim_submitted',
  'claim_status_changed',
  'claim_pack_generated',
  'claim_pack_upgraded',
  'document_requested',
  'triage_complete',
  'escalation_accepted',
  'escalation_declined',
] as const;

/**
 * `new_message` is shared across claim and non-claim uses, so any row (of any type) whose link
 * starts with one of these prefixes is also a claim notice. Same reader-side rule as above: extend
 * the prefixes when a writer adds a new claim link form.
 */
export const MEMBER_CLAIM_URL_PREFIX = '/member/claims';
export const DASHBOARD_CLAIM_URL_PREFIX = '/dashboard/claims/';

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

function memberClaimNotice(): SQL {
  // isNotNull keeps a link-less row a definite non-match, so NOT (...) never turns NULL and drops it.
  return or(
    inArray(notifications.type, [...MEMBER_CLAIM_NOTIFICATION_TYPES]),
    and(
      isNotNull(notifications.actionUrl),
      or(
        like(notifications.actionUrl, `${MEMBER_CLAIM_URL_PREFIX}%`),
        like(notifications.actionUrl, `${DASHBOARD_CLAIM_URL_PREFIX}%`)
      )
    )
  )!;
}

/**
 * The inbox rows the reader may see or change, by the role the reader holds now: undefined (no
 * further condition) for a staff-side role, every row except the staff-only and member-claim ones
 * for an agent, otherwise every row except the staff-only ones.
 * The role must come from the current session or authority, never from the stored row.
 */
export function inboxAudienceCondition(currentRole: string | null | undefined): SQL | undefined {
  if (isStaffOrHigher(currentRole)) return undefined;
  if (currentRole === 'agent') return and(not(staffOnlyNotice()), not(memberClaimNotice()));
  return not(staffOnlyNotice());
}
