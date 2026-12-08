import {
  canStaffChangeCase,
  resolveRecoveryDecisionActor,
  STAFF_SCOPE_ACCESS_DENIED_ERROR,
} from '@interdomestik/domain-claims';
import { saveClaimEscalationAgreementCore as saveClaimEscalationAgreementCoreDomain } from '@interdomestik/domain-claims/staff-claims/save-escalation-agreement';

import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import { logAuditEvent } from '@/lib/audit';
import { runCommercialActionWithIdempotency } from '@/lib/commercial-action-idempotency';
import { revalidatePath } from 'next/cache';

import type { Session } from './context';
import type {
  ActionResult,
  ClaimEscalationAgreementSnapshot,
  SaveClaimEscalationAgreementInput,
} from './types';

const LOCALES = ['sq', 'en', 'sr', 'mk', 'de'] as const;

function revalidatePathForAllLocales(path: string) {
  for (const locale of LOCALES) {
    revalidatePath(`/${locale}${path}`);
  }
}

export async function saveClaimEscalationAgreementCore(
  params: SaveClaimEscalationAgreementInput & {
    idempotencyKey?: string;
    authority: TenantAuthority | null;
    requestHeaders?: Headers;
    session: NonNullable<Session> | null;
  }
): Promise<ActionResult<ClaimEscalationAgreementSnapshot>> {
  // The staff actor bound to the authority principal (the session must match it), as the command
  // binds it; its id owns the reservation.
  const actor = resolveRecoveryDecisionActor(params.authority, params.session);
  if (params.session?.user?.role !== 'staff' || !params.authority || !actor) {
    return { success: false, error: 'Unauthorized' };
  }
  const claimId = typeof params.claimId === 'string' ? params.claimId.trim() : '';
  if (!claimId) return { success: false, error: 'Claim ID is required' };
  // Only the assignee reaches the idempotency helper: anyone else is refused before a key is
  // reserved or a stored outcome replayed. The command re-checks under its claim lock.
  if (!(await canStaffChangeCase(params.authority, claimId))) {
    return { success: false, error: STAFF_SCOPE_ACCESS_DENIED_ERROR };
  }

  const result = await runCommercialActionWithIdempotency({
    action: 'staff-claims.save-escalation-agreement',
    scope: {
      kind: 'tenant',
      actorUserId: actor.id,
      authority: params.authority,
    },
    idempotencyKey: params.idempotencyKey,
    requestFingerprint: {
      claimId: params.claimId,
      decisionNextStatus: params.decisionNextStatus,
      decisionReason: params.decisionReason,
      feePercentage: params.feePercentage,
      legalActionCapPercentage: params.legalActionCapPercentage,
      minimumFee: params.minimumFee,
      paymentAuthorizationState: params.paymentAuthorizationState,
      termsVersion: params.termsVersion,
    },
    execute: () => saveClaimEscalationAgreementCoreDomain(params, { logAuditEvent }),
  });

  // A replay returns a stored success without reaching the command's locked check: re-check the
  // assignment before answering success, so a reassignment that landed meanwhile is refused.
  if (result.success && !(await canStaffChangeCase(params.authority, claimId))) {
    return { success: false, error: STAFF_SCOPE_ACCESS_DENIED_ERROR };
  }

  if (result.success) {
    revalidatePathForAllLocales(`/staff/claims/${params.claimId}`);
    revalidatePathForAllLocales('/staff/claims');
  }

  return result;
}
