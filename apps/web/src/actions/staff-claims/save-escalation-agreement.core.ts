import { saveClaimEscalationAgreementCore as saveClaimEscalationAgreementCoreDomain } from '@interdomestik/domain-claims/staff-claims/save-escalation-agreement';

import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import { logAuditEvent } from '@/lib/audit';
import { buildCaseWriteReplay } from '@/lib/commercial-action-idempotency';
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
  if (params.session?.user?.role !== 'staff' || !params.authority) {
    return { success: false, error: 'Unauthorized' };
  }

  // The command looks the key up and records it inside its transaction, after its locked
  // assignment check, so a refused actor neither reserves a key nor replays a stored outcome.
  const replay = buildCaseWriteReplay({
    action: 'staff-claims.save-escalation-agreement',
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
  });
  const result = await saveClaimEscalationAgreementCoreDomain(params, { logAuditEvent, replay });

  if (result.success) {
    revalidatePathForAllLocales(`/staff/claims/${params.claimId}`);
    revalidatePathForAllLocales('/staff/claims');
  }

  return result;
}
