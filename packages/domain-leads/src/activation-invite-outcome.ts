import type { TenantTransaction } from '@interdomestik/database';
import { auditLog } from '@interdomestik/database/schema';
import { leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema/leads';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import {
  hasHeldActivationResend,
  readDeliveryOutcome,
  reserveDeliveryOutcome,
} from '@interdomestik/domain-communications/notification-deliveries';
import { and, eq, sql } from 'drizzle-orm';

export const RESEND_ACTIVATION_INVITE_ACTION = 'MEMBER_ACTIVATION_INVITE_RESENT';

async function hasTrackedResend(tx: TenantTransaction, tenantId: string, memberId: string) {
  const [row] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenantId, tenantId),
        eq(auditLog.action, RESEND_ACTIVATION_INVITE_ACTION),
        eq(auditLog.entityType, 'payment_attempt'),
        sql`${auditLog.metadata}->>'memberId' = ${memberId} and ${auditLog.metadata}->>'outcomeTracked' = 'true'`
      )
    )
    .limit(1);
  return !!row;
}

export async function reserveActivationInvite(tx: TenantTransaction, id: string) {
  const result = await reserveDeliveryOutcome(tx, { id, kind: 'activation', channel: 'email' });
  if (result.inserted) return result.reservation;
}

export async function hasHeldActivationInvite(
  tx: TenantTransaction,
  memberId: string,
  conversionOutcomeId: string
) {
  const outcome = await readDeliveryOutcome(tx, conversionOutcomeId);
  if (outcome && (outcome.kind !== 'activation' || outcome.channel !== 'email')) {
    throw new Error('Activation outcome identity mismatch');
  }
  const state = outcome?.state;
  return (
    state === 'reserved' ||
    state === 'dispatching' ||
    state === 'unconfirmed' ||
    (await hasHeldActivationResend(tx, memberId, RESEND_ACTIVATION_INVITE_ACTION))
  );
}

export async function reserveConversionInvite(
  authority: TenantAuthority,
  input: { attemptId: string; tenantId: string; memberId: string; outcomeId: string }
) {
  const { attemptId, tenantId, memberId, outcomeId } = input;
  return withTenantAuthority(authority, async tx => {
    const [attempt] = await tx
      .select({ leadId: leadPaymentAttempts.leadId })
      .from(leadPaymentAttempts)
      .where(
        and(
          eq(leadPaymentAttempts.id, attemptId),
          eq(leadPaymentAttempts.tenantId, tenantId),
          eq(leadPaymentAttempts.status, 'succeeded')
        )
      )
      .for('update');
    if (!attempt) return undefined;
    const [lead] = await tx
      .select({ id: memberLeads.id })
      .from(memberLeads)
      .where(
        and(
          eq(memberLeads.id, attempt.leadId),
          eq(memberLeads.tenantId, tenantId),
          eq(memberLeads.convertedUserId, memberId),
          eq(memberLeads.status, 'converted')
        )
      )
      .for('update');
    // If an operator already admitted the first invite after conversion, let that invite stand.
    if (!lead || (await hasTrackedResend(tx, tenantId, memberId))) return undefined;
    return reserveActivationInvite(tx, outcomeId);
  });
}
