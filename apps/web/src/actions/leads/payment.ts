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
      const result = await startPayment(
        {
          agentId: actorAgentId,
          branchId,
          authority: ctx.authority,
        },
        parsed.data
      );
      if (!result.ok) {
        if (result.code === 'not_found') {
          return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
        }
        if (result.code === 'forbidden') return actionFailure('FORBIDDEN');
        return actionFailure(result.code);
      }
      const { attemptId, status, method } = result;
      return { attemptId, status, method };
    } catch (error) {
      return leadSalesClosedFailure(error);
    }
  });
}
