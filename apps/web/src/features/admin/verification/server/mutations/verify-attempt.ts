import { isAutomatedEmail } from '@interdomestik/domain-communications/email';
import { reportServerError } from '@interdomestik/domain-communications/server-error';
import { CashDecisionError, decideCash } from '@interdomestik/domain-leads/cash-decision';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import type { z } from 'zod';
import type { verifyCashSchema } from '../schemas';
import { resolveVerificationReadScope, withSessionStaffBranch } from '../queries/read-access';
import { notifyPaymentVerificationUpdate } from '@/lib/notifications';
import { paymentCopy } from '@/lib/notifications/payment-notice';
import { sendMemberActivationInvite } from '@/lib/member-activation-invite';
import type { ConvertLeadResult } from '@interdomestik/domain-leads/convert';
import { isMemberEmailConflictError } from '@interdomestik/domain-leads/member-email-conflict';
import { ProtectedActionContext } from '@/lib/safe-action';
import { actionFailure } from '@/lib/safe-action.failure';
import { finishCashMail, scheduleCashMail } from './cash-mail';

type PendingFulfillment = {
  fulfillment: 'pending';
  reason?: 'member_email_conflict';
  message: string;
};

type CashDecisionResult = Awaited<ReturnType<typeof decideCash>>;

/** An approved payment whose member setup did not complete; logged without the member's email. */
function pendingFulfillment(leadId: string, err: unknown): PendingFulfillment {
  const conflict = isMemberEmailConflictError(err);
  // Redacted: SQL parameters and conflict details can carry the member's email.
  console.error('Lead conversion failed', {
    leadId,
    reason: conflict ? 'member_email_conflict' : ((err as Error | null)?.name ?? 'unknown'),
  });
  // The payment stays verified and the lead stays 'paid'; approving again retries the setup.
  // An email that already has an account is never attached: an operator reconciles it.
  if (!conflict)
    return { fulfillment: 'pending', message: 'Payment approved; membership setup is pending.' };
  return {
    fulfillment: 'pending',
    reason: 'member_email_conflict',
    message: 'Payment approved; the email already belongs to an account and needs reconciliation.',
  };
}

function cashVerificationResponse(result: CashDecisionResult) {
  const { success, decision, leadId, status, observedVersion, isResubmission } = result;
  return {
    success,
    decision,
    leadId,
    status,
    observedVersion,
    isResubmission,
    ...('replay' in result && { replay: result.replay }),
    ...('recordedStatus' in result && { recordedStatus: result.recordedStatus }),
    ...('message' in result && { message: result.message }),
  };
}

export async function verifyCashAttemptCore(
  ctx: ProtectedActionContext,
  input: z.infer<typeof verifyCashSchema>
) {
  const { authority, tenantId } = ctx;
  const { attemptId } = input;
  const scope = resolveVerificationReadScope(withSessionStaffBranch(ctx));
  const grant = readTenantAuthority(authority);
  if (
    scope.kind === 'none' ||
    grant.tenantId !== tenantId ||
    grant.principal?.userId !== ctx.session.user.id ||
    grant.principal.role !== ctx.userRole ||
    (scope.kind === 'branch' && grant.principal.branchId !== scope.branchId)
  )
    throw actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
  const result = await decideCash(authority, input, paymentCopy, !isAutomatedEmail()).catch(
    error => {
      if (!(error instanceof CashDecisionError)) throw error;
      if (error.code === 'NOT_FOUND')
        throw actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
      throw actionFailure(error.code);
    }
  );
  const { email, rejection } = result;
  const txResult = cashVerificationResponse(result);
  if (rejection && !(await sendRejectionNotice(authority, input, rejection, email))) {
    return { ...txResult, notice: 'pending' as const };
  }

  if (email) {
    await scheduleCashMail(authority, email, rejection && { ...rejection, note: input.note });
  }

  // I. Create Member User (outside tx for better retry semantics)
  if (txResult.decision === 'approve' && txResult.leadId) {
    try {
      const { convertLeadToMember } = await import('@interdomestik/domain-leads/convert');
      const conversionResult = await convertLeadToMember(authority, {
        leadId: txResult.leadId,
        admission: { kind: 'verified_cash', attemptId },
      });
      if (conversionResult) {
        return await inviteConvertedMember(conversionResult, tenantId);
      }
    } catch (err) {
      return { ...txResult, ...pendingFulfillment(txResult.leadId, err) };
    }
    // Already converted: the clerk may be repeating an approval whose answer was lost.
    return { ...txResult, ...(await convertedLastDay(authority, txResult.leadId)) };
  }

  return txResult;
}

async function sendRejectionNotice(
  authority: ProtectedActionContext['authority'],
  input: Pick<z.infer<typeof verifyCashSchema>, 'attemptId' | 'note'>,
  rejection: NonNullable<CashDecisionResult['rejection']>,
  email: CashDecisionResult['email']
) {
  try {
    const sent = await notifyPaymentVerificationUpdate(
      rejection.agentId,
      '',
      {
        leadName: rejection.leadName,
        amount: rejection.amount,
        currency: rejection.currency,
        status: 'rejected',
        note: input.note,
        link: '/agent/leads',
      },
      { authority, inboxOnly: true }
    );
    if (!sent.success)
      throw new Error('Payment verification notifier returned a failure', { cause: sent });
    return true;
  } catch (error) {
    console.error('Payment verification notice not sent', {
      attemptId: input.attemptId,
      err: error,
    });
    if (email)
      await finishCashMail(authority, email.id, {
        state: 'failed',
        causeCode: 'preparation_failed',
      });
    return false;
  }
}

type ConvertedLastDay = { lastCoveredDay?: string } | { lastCoveredDayRead: 'failed' };

/**
 * The last covered day for a repeated approval. The approval stands when the read fails; the
 * answer then says so, because a missing day alone would mean a membership without an end.
 */
async function convertedLastDay(
  authority: ProtectedActionContext['authority'],
  leadId: string
): Promise<ConvertedLastDay> {
  try {
    const { readConvertedLastCoveredDay } = await import('@interdomestik/domain-leads/convert');
    const day = await readConvertedLastCoveredDay(authority, { leadId });
    return day ? { lastCoveredDay: day } : {};
  } catch (error) {
    reportServerError('Last covered day not read after an approval', error);
    return { lastCoveredDayRead: 'failed' };
  }
}

async function inviteConvertedMember(
  conversionResult: Pick<ConvertLeadResult, 'email' | 'userId' | 'memberNumber' | 'lastCoveredDay'>,
  tenantId: string
) {
  // The member is created unverified and invited to set a password (ACQ-2b2, owner decision B).
  const invite = await sendMemberActivationInvite({
    email: conversionResult.email,
    tenantId,
  });
  if (!invite.sent && invite.reason !== 'email_suppressed') {
    console.error('Member activation invite not sent', {
      userId: conversionResult.userId,
      reason: invite.reason,
    });
  }
  const unsent = invite.sent || invite.reason !== 'email_suppressed' ? 'pending' : 'skipped';
  return {
    success: true,
    status: 'succeeded' as const,
    memberNumber: conversionResult.memberNumber,
    userId: conversionResult.userId,
    // Named in the confirmation: the cash membership ends after this day.
    lastCoveredDay: conversionResult.lastCoveredDay,
    invite: invite.sent ? ('sent' as const) : unsent,
  };
}
