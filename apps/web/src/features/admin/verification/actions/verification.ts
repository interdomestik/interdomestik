'use server';

import { leadSalesClosedFailure } from '@/actions/leads/sales-closed';
import { defineAction, runAuthenticatedAction } from '@/lib/safe-action';
import { actionFailure, isActionFailure } from '@/lib/safe-action.failure';
import { ROLES } from '@interdomestik/shared-auth';
import { refresh } from 'next/cache';
import { redactVerificationRequestsForRole } from '../server/branch-manager-redaction';
import { withSessionStaffBranch } from '../server/queries/read-access';
import {
  getVerificationRequests,
  resendActivationInviteCore,
  resendActivationInviteSchema,
  resubmitCashAttemptCore,
  resubmitCashSchema,
  verifyCashAttemptCore,
  verifyCashSchema,
  type VerificationView,
} from '../server/verification.core';

export async function getVerificationRequestsAction(params: {
  view: VerificationView;
  query?: string;
}) {
  return runAuthenticatedAction(async ctx => {
    const requests = await getVerificationRequests(withSessionStaffBranch(ctx), params);
    return redactVerificationRequestsForRole(requests, ctx.userRole);
  });
}

export const verifyCashAttemptAction = defineAction({
  name: 'verification.verifyCashAttempt',
  basis: {
    kind: 'role',
    roles: [ROLES.staff, ROLES.admin, ROLES.tenant_admin, ROLES.super_admin, ROLES.branch_manager],
  },
  input: verifyCashSchema,
  subject: { type: 'none' },
  async handler(data, ctx) {
    if (
      (data.decision === 'needs_info' ? !data.key : Object.hasOwn(data, 'key')) ||
      (data.decision !== 'approve' && !data.note?.trim())
    ) {
      return actionFailure('VALIDATION_ERROR');
    }
    try {
      return await verifyCashAttemptCore(ctx, data);
    } catch (error) {
      if (isActionFailure(error)) return error;
      return leadSalesClosedFailure(error);
    }
  },
});

export const resubmitCashAttemptAction = defineAction({
  name: 'verification.resubmitCashAttempt',
  basis: { kind: 'role', roles: [ROLES.agent] },
  input: resubmitCashSchema,
  subject: { type: 'none' },
  async handler(input, ctx) {
    try {
      await resubmitCashAttemptCore(ctx, input);
    } catch (error) {
      if (isActionFailure(error)) {
        return error;
      }
      return leadSalesClosedFailure(error);
    }
  },
});

export async function resendActivationInviteAction(input: unknown) {
  return runAuthenticatedAction(async ctx => {
    const data = resendActivationInviteSchema.parse(input);
    const result = await resendActivationInviteCore(ctx, data);
    // An attempt is in the audit log even when the delivery failed; an active member must no
    // longer be offered the invite. The other refusals change nothing.
    if (result.success || result.error === 'already_active' || result.error === 'delivery_failed')
      refresh();
    return result;
  });
}
