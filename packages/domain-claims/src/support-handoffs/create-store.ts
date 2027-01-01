import { supportHandoffs, type TenantTransaction } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

import { withRefusalDetail } from '../refusal-detail';
import { deriveSupportHandoffSignals } from './derivation';
import {
  type ClaimContext,
  getMemberSubscriptionBranch,
  getOwnedClaimContext,
  getOwnStoredHandoff,
} from './create-store-queries';
import type { SupportHandoffContactPreference, SupportHandoffSource } from './types';

function deriveSource(args: {
  claimContext: ClaimContext | null;
  sourceClaimId: string;
  sourceHint: string | null;
}): SupportHandoffSource {
  if (args.sourceHint === 'member_claim_detail' && args.sourceClaimId === args.claimContext?.id) {
    return 'member_claim_detail';
  }

  return 'member_help';
}

const CONFLICT = {
  success: false as const,
  code: 'CONFLICT' as const,
  error: 'Another message was sent under this id',
};

/** What the earlier sending under this id means for this one; null when nothing of the member is there. */
async function settleStored(
  tx: Pick<TenantTransaction, 'select'>,
  message: {
    contactPreference: SupportHandoffContactPreference;
    handoffId: string;
    memberId: string;
    message: string;
    requestedClaimId: string | null;
    subject: string;
    tenantId: string;
  }
) {
  const stored = await getOwnStoredHandoff(tx, message);
  if (!stored) return null;
  const same =
    stored.claimId === message.requestedClaimId &&
    stored.contactPreference === message.contactPreference &&
    stored.message === message.message &&
    stored.subject === message.subject;
  return same ? { success: true as const, replayed: true as const } : CONFLICT;
}

/**
 * Stores one message for one id. A repeat of the same message finds the stored row and writes
 * nothing; the same id with another text, case, member or tenant is refused.
 */
export async function persistMemberSupportHandoff(params: {
  authority: TenantAuthority;
  contactPreference: SupportHandoffContactPreference;
  handoffId: string;
  memberBranchId?: string | null;
  memberId: string;
  message: string;
  now: Date;
  requestedClaimId: string | null;
  sourceClaimId: string;
  sourceHint: string | null;
  subject: string;
}) {
  const { tenantId } = readTenantAuthority(params.authority);
  return withTenantAuthority(params.authority, async tx => {
    const message = { ...params, tenantId };
    // Before every other check: what is stored stays stored, also when the case has changed since.
    const earlier = await settleStored(tx, message);
    if (earlier) return earlier;

    const claimContext = params.requestedClaimId
      ? await getOwnedClaimContext({
          database: tx,
          claimId: params.requestedClaimId,
          memberId: params.memberId,
          tenantId,
        })
      : null;

    if (params.requestedClaimId && claimContext == null) {
      return withRefusalDetail(
        { success: false as const, error: 'Claim not found or access denied', code: undefined },
        'targetRefused',
        params.requestedClaimId
      );
    }

    const branchId =
      claimContext?.branchId ??
      params.memberBranchId ??
      (await getMemberSubscriptionBranch(tx, {
        memberId: params.memberId,
        tenantId,
      }));
    if (!branchId)
      return {
        success: false as const,
        error: 'Branch is required for support routing',
        code: undefined,
      };

    const signals = deriveSupportHandoffSignals({ claim: claimContext });
    const source = deriveSource({
      claimContext,
      sourceClaimId: params.sourceClaimId,
      sourceHint: params.sourceHint,
    });

    const inserted = await tx
      .insert(supportHandoffs)
      .values({
        id: params.handoffId,
        tenantId,
        memberId: params.memberId,
        branchId,
        claimId: claimContext?.id ?? null,
        source,
        subject: params.subject,
        message: params.message,
        contactPreference: params.contactPreference,
        status: 'open',
        urgency: signals.urgency,
        trustRisk: signals.trustRisk,
        createdAt: params.now,
        updatedAt: params.now,
      })
      .onConflictDoNothing({ target: supportHandoffs.id })
      .returning({ id: supportHandoffs.id });
    // The same id was stored between the look and the write, or it belongs to somebody else.
    if (inserted.length === 0) return (await settleStored(tx, message)) ?? CONFLICT;

    return {
      success: true as const,
      replayed: false as const,
      claimId: claimContext?.id ?? null,
      signals,
      source,
    };
  });
}
