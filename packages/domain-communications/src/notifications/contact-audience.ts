import { notifications, officeAgentContactRequests } from '@interdomestik/database/schema';
import { and, eq, inArray, isNotNull, not, or, sql, type SQL } from 'drizzle-orm';

import {
  CONTACT_OUTCOME_NOTICE,
  CONTACT_OUTCOME_WORKSPACE,
  CONTACT_REQUEST_NOTICE,
  CONTACT_REQUEST_WORKSPACE,
} from './contact-notice-types';
import type { InboxOwner } from './inbox-owner';

function contactRole(owner: InboxOwner) {
  if (!owner.contactScope) return null;
  if (owner.role === 'agent') return 'agent';
  if (owner.role === 'staff' || owner.role === 'branch_manager') return 'office';
  return null;
}

export function requiresContactPrincipal(owner: InboxOwner): boolean {
  return contactRole(owner) !== null;
}

function hasVisibleRequestLink(role: 'agent' | 'office'): SQL {
  const request = officeAgentContactRequests;
  const link =
    role === 'agent'
      ? and(eq(request.agentNoticeId, notifications.id), eq(request.agentId, notifications.userId))
      : and(eq(request.officeNoticeId, notifications.id), isNotNull(request.outcome));
  const scoped = and(eq(request.tenantId, notifications.tenantId), link);
  // The linked request is visible only under its current, forced row policy for this principal.
  return sql`exists (select 1 from ${request} where ${scoped})`;
}

export function contactRequestInboxCondition(owner: InboxOwner): SQL {
  const ordinary = not(
    inArray(notifications.type, [CONTACT_REQUEST_NOTICE, CONTACT_OUTCOME_NOTICE])
  );
  const role = contactRole(owner);
  if (!role) return ordinary;

  const noticeType = role === 'agent' ? CONTACT_REQUEST_NOTICE : CONTACT_OUTCOME_NOTICE;
  const actionUrl = role === 'agent' ? CONTACT_REQUEST_WORKSPACE : CONTACT_OUTCOME_WORKSPACE;
  return or(
    ordinary,
    and(
      eq(notifications.type, noticeType),
      eq(notifications.actionUrl, actionUrl),
      hasVisibleRequestLink(role)
    )
  )!;
}
