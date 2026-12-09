import type { TenantTransaction } from '@interdomestik/database';
import { notifications, officeAgentContactRequests } from '@interdomestik/database/schema';
import { and, eq, exists, inArray, isNotNull, not, or, sql, type SQL } from 'drizzle-orm';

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

function hasVisibleRequestLink(
  tx: Pick<TenantTransaction, 'select'>,
  role: 'agent' | 'office'
): SQL {
  // A table owner or BYPASSRLS connection must not substitute a linked row for a policy decision.
  // Keep this check inside the linked-notice branch so ordinary notifications remain available.
  return and(
    sql`pg_catalog.row_security_active('public.office_agent_contact_requests'::pg_catalog.regclass)`,
    exists(
      // db-access-guard: tenant-scoped -- reason: the correlated request must match the inbox tenant and its current row policy.
      tx
        .select({ id: officeAgentContactRequests.id })
        .from(officeAgentContactRequests)
        .where(
          and(
            eq(officeAgentContactRequests.tenantId, notifications.tenantId),
            role === 'agent'
              ? and(
                  eq(officeAgentContactRequests.agentNoticeId, notifications.id),
                  eq(officeAgentContactRequests.agentId, notifications.userId)
                )
              : and(
                  eq(officeAgentContactRequests.officeNoticeId, notifications.id),
                  isNotNull(officeAgentContactRequests.outcome)
                )
          )
        )
    )
  )!;
}

export function contactRequestInboxCondition(
  tx: Pick<TenantTransaction, 'select'>,
  owner: InboxOwner
): SQL {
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
      hasVisibleRequestLink(tx, role)
    )
  )!;
}
