import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { readActiveBranchStaff } from './active-branch-staff';
import {
  followsUp,
  isVerifiedConversion,
  sameDraftBranch,
  type ConversionEligibility,
  type DraftScope,
  type DraftSnapshot,
  type FollowUpOwner,
  type MemberVerification,
} from './pre-intake-proof';

const id = z.string().trim().min(1).max(128);
const draftInput = z
  .strictObject({
    source: z.enum(['phone', 'office']),
    received: z.string().trim().max(1000),
    missing: z.string().trim().max(1000),
    followUpOwnerId: id,
  })
  .refine(({ received, missing }) => received.length > 0 || missing.length > 0);
const conversionInput = z.strictObject({
  draftId: id,
  expectedRevision: z.int().nonnegative(),
  requestId: id,
});
type CreateRequest = z.output<typeof draftInput>;
type ConvertRequest = z.output<typeof conversionInput>;
type Refusal = { ok: false; code: 'invalid' | 'not_found' };
type ConversionContext = Readonly<{
  actorActive: boolean;
  draft: DraftSnapshot | null;
  owner: FollowUpOwner | null;
  verification: MemberVerification | null;
  eligibility: ConversionEligibility | null;
  nowMs: number;
  receipt?: Readonly<{ actorId: string; request: ConvertRequest; claimId: string }>;
}>;
type ConvertPlan = DraftScope &
  Readonly<{
    draftId: string;
    actorId: string;
    memberId: string;
    verificationId: string;
    caseFieldsDigest: string;
  }>;
type ConversionDecision =
  | Refusal
  | { ok: false; code: 'conflict' | 'verification_required' }
  | { ok: true; decision: 'replay'; claimId: string }
  | { ok: true; decision: 'convert'; request: ConvertRequest; plan: ConvertPlan };

export function decideDraftCreation(
  authority: TenantAuthority | null,
  input: unknown,
  { actorActive, owner }: { actorActive: boolean; owner: FollowUpOwner | null }
):
  | Refusal
  | {
      ok: true;
      decision: 'create_internal_draft';
      plan: DraftScope & CreateRequest & { creatorId: string };
    } {
  const actor = readActiveBranchStaff(authority, actorActive);
  if (!actor) return { ok: false, code: 'not_found' };
  const parsed = draftInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' };
  if (!followsUp(owner, actor, parsed.data.followUpOwnerId))
    return { ok: false, code: 'not_found' };
  return {
    ok: true,
    decision: 'create_internal_draft',
    plan: {
      ...parsed.data,
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      creatorId: actor.userId,
    },
  };
}

export function decideDraftConversion(
  authority: TenantAuthority | null,
  input: unknown,
  context: ConversionContext
): ConversionDecision {
  const actor = readActiveBranchStaff(authority, context.actorActive);
  if (!actor) return { ok: false, code: 'not_found' };
  const parsed = conversionInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' };
  const request = parsed.data;
  const { draft, owner, verification, eligibility, nowMs, receipt } = context;
  if (!draft || request.draftId !== draft.id || !sameDraftBranch(actor, draft)) {
    return { ok: false, code: 'not_found' };
  }
  const followsThisDraft =
    actor.userId === draft.followUpOwnerId && followsUp(owner, draft, actor.userId);
  if (actor.userId !== draft.creatorId && !followsThisDraft) {
    return { ok: false, code: 'not_found' };
  }
  if (draft.state === 'converted') {
    if (!receipt?.claimId || receipt.actorId !== actor.userId)
      return { ok: false, code: 'not_found' };
    if (!isDeepStrictEqual(receipt.request, request)) return { ok: false, code: 'conflict' };
    return { ok: true, decision: 'replay', claimId: receipt.claimId };
  }
  if (draft.state !== 'internal' || draft.revision !== request.expectedRevision) {
    return { ok: false, code: 'conflict' };
  }
  if (!isVerifiedConversion(verification, eligibility, actor, draft, nowMs)) {
    return { ok: false, code: 'verification_required' };
  }
  return {
    ok: true,
    decision: 'convert',
    request,
    plan: {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      draftId: draft.id,
      actorId: actor.userId,
      memberId: verification.memberId,
      verificationId: verification.id,
      caseFieldsDigest: verification.caseFieldsDigest,
    },
  };
}
