import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { ROLES } from '@interdomestik/shared-auth';

import type { SkipReason } from './notification-deliveries/types';
import { parseMailbox } from './recipient-allow-list';

const OFFICE_ROLES = new Set<string>([
  ROLES.staff,
  ROLES.branch_manager,
  ROLES.tenant_admin,
  ROLES.admin,
]);
const PRODUCERS = ['office', 'claim', 'credential', 'legacy'] as const;
type Producer = (typeof PRODUCERS)[number];

type RecipientSnapshot = Readonly<{
  tenantId: string;
  userId: string;
  role: string | null;
  accountStatus: 'active' | 'inactive' | 'unknown';
  tenantActive: boolean;
  branchStatus: 'active' | 'inactive' | 'none' | 'unknown';
  email: string;
  emailVerified: boolean;
  emailSuppressed: boolean;
}>;

type Attempt = Readonly<{
  mode: string | undefined;
  authority: TenantAuthority | null;
  eventTenantId: string;
  // 'claim' covers the two WP-11 staff claim/message email events only.
  producer: Producer;
  operationId: string;
  recipientUserId: string | null;
  eventAllowsRecipient: boolean;
  recipient: RecipientSnapshot | null;
}>;

type OfficeSkipReason = Extract<
  SkipReason,
  'recipient_missing' | 'recipient_out_of_scope' | 'email_unverified' | 'email_suppressed'
>;
type SkippedReceipt =
  | {
      state: 'skipped';
      scope: 'tenant';
      key: string;
      reason: OfficeSkipReason;
    }
  | {
      state: 'skipped';
      scope: 'system-deny-only';
      key: string;
      reason: 'authority_missing';
    };

type Decision =
  | { outcome: 'eligible'; mailbox: string }
  | { outcome: 'skipped'; receipt: SkippedReceipt }
  | { outcome: 'failed'; reason: 'operation_identity_invalid' };

function isEvidenceIdentifier(value: string): boolean {
  return typeof value === 'string' && /^[\w-]{1,128}$/u.test(value) && value.trim() === value;
}

function getEventTenant(attempt: Attempt): string | null {
  if (!attempt.authority) return null;

  try {
    const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(attempt.authority);
    const permittedPurpose =
      (purpose === 'session' && principal !== null) ||
      (purpose === 'scheduled-work' && principal === null);
    if (
      permittedPurpose &&
      tenantId === accessTenantId &&
      tenantId === attempt.eventTenantId &&
      isEvidenceIdentifier(tenantId)
    ) {
      return tenantId;
    }
  } catch {
    return null;
  }
  return null;
}

function hasSuppliedEnvelope(attempt: Attempt): boolean {
  return 'to' in attempt || 'cc' in attempt || 'bcc' in attempt || 'envelope' in attempt;
}

type RecipientDecision = { outcome: 'eligible'; mailbox: string } | { reason: OfficeSkipReason };

function evaluateRecipient(attempt: Attempt, tenantId: string): RecipientDecision {
  if (
    attempt.mode !== 'office' ||
    !['office', 'claim'].includes(attempt.producer) ||
    hasSuppliedEnvelope(attempt)
  ) {
    return { reason: 'email_suppressed' };
  }

  const { recipient, recipientUserId } = attempt;
  if (!recipient || !recipientUserId) return { reason: 'recipient_missing' };
  if (
    recipient.tenantId !== tenantId ||
    recipient.userId !== recipientUserId ||
    !isEvidenceIdentifier(recipientUserId) ||
    recipient.accountStatus !== 'active' ||
    recipient.tenantActive !== true ||
    !['active', 'none'].includes(recipient.branchStatus) ||
    !OFFICE_ROLES.has(recipient.role ?? '') ||
    (attempt.producer === 'claim' &&
      recipient.role !== ROLES.staff &&
      recipient.role !== ROLES.tenant_admin) ||
    attempt.eventAllowsRecipient !== true
  ) {
    return { reason: 'recipient_out_of_scope' };
  }
  if (recipient.emailVerified !== true) return { reason: 'email_unverified' };
  if (recipient.emailSuppressed !== false || typeof recipient.email !== 'string') {
    return { reason: 'email_suppressed' };
  }
  const normalized = parseMailbox(recipient.email);
  if (!normalized || recipient.email.toLowerCase() !== `${normalized.local}@${normalized.domain}`) {
    return { reason: 'email_suppressed' };
  }
  return { outcome: 'eligible', mailbox: recipient.email };
}

/** Models admission only. Eligibility is not an authorization to call a transport. */
export function evaluateClosedOfficeMail(attempt: Attempt): Decision {
  if (!PRODUCERS.includes(attempt.producer) || !isEvidenceIdentifier(attempt.operationId)) {
    return { outcome: 'failed', reason: 'operation_identity_invalid' };
  }

  const scopeKey = [attempt.producer, attempt.operationId, 'email'];
  const tenantId = getEventTenant(attempt);
  if (!tenantId) {
    return {
      outcome: 'skipped',
      receipt: {
        state: 'skipped',
        scope: 'system-deny-only',
        key: JSON.stringify(['system-deny-only', ...scopeKey]),
        reason: 'authority_missing',
      },
    };
  }

  const decision = evaluateRecipient(attempt, tenantId);
  if ('outcome' in decision) return decision;
  const id = attempt.recipient?.tenantId === tenantId ? attempt.recipient.userId : null;
  const recipientId = id && id === attempt.recipientUserId && isEvidenceIdentifier(id) ? id : null;
  return skippedForTenant(tenantId, scopeKey, recipientId, decision.reason);
}

function skippedForTenant(
  tenantId: string,
  key: readonly string[],
  userId: string | null,
  reason: OfficeSkipReason
): Decision {
  return {
    outcome: 'skipped',
    receipt: {
      state: 'skipped',
      scope: 'tenant',
      key: JSON.stringify([tenantId, ...key, userId]),
      reason,
    },
  };
}
