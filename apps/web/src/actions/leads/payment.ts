'use server';

import { actionFailure, runAuthenticatedAction } from '@/lib/safe-action';
import { issuesOf } from '@/lib/safe-action.issues';
import { ROLE_AGENT } from '@/lib/roles.core';
import { startPayment, startPaymentSchema } from '@interdomestik/domain-leads';
import { UnauthorizedError } from '@interdomestik/shared-auth/errors';
import { leadSalesClosedFailure } from './sales-closed';

export async function startPaymentAction(input: unknown) {
  return runAuthenticatedAction(async ctx => {
    const parsed = startPaymentSchema.safeParse(input);
    if (!parsed.success) {
      return actionFailure('VALIDATION_ERROR', undefined, { issues: issuesOf(parsed.error) });
    }
    const { actorAgentId, branchId } = ctx.scope;
    if (ctx.userRole !== ROLE_AGENT || !actorAgentId || !branchId) {
      throw new UnauthorizedError('Unauthorized');
    }

    try {
      return await startPayment(
        {
          agentId: actorAgentId,
          branchId,
          authority: ctx.authority,
        },
        parsed.data
      );
    } catch (error) {
      return leadSalesClosedFailure(error);
    }
  });
}
