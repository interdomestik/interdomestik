import {
  claimEscalationAgreements,
  claims,
  eq,
  type DomainEventTx,
  type TenantTransaction,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { z } from 'zod';

import { resolveBoundClaimPrincipal } from '../claims/status-actor';
import type { ClaimsSession } from '../claims/types';
import {
  beginCaseWriteKey,
  CaseWriteRollback,
  finishCaseWriteKey,
  peekCaseWriteKey,
  type CaseWriteDeps,
} from './case-write-replay';
import { buildCommercialHandlingScopeFailure } from './commercial-handling-scope';
import {
  buildEscalationAgreementSnapshot,
  recordEscalationAgreementEvent,
} from './escalation-agreement-record';
import { buildStaffCaseChangeWhere, STAFF_SCOPE_ACCESS_DENIED_ERROR } from './scope';
import type { ActionResult, SaveClaimEscalationAgreementInput } from './types';
import { ESCALATION_DECISION_NEXT_STATUSES, PAYMENT_AUTHORIZATION_STATES } from './types';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

type EscalationAgreementResult = ActionResult<ReturnType<typeof buildEscalationAgreementSnapshot>>;

const saveClaimEscalationAgreementSchema = z
  .object({
    claimId: z.string().trim().min(1, 'Claim ID is required'),
    decisionNextStatus: z.enum(ESCALATION_DECISION_NEXT_STATUSES),
    decisionReason: z.string().trim().min(1, 'Decision reason is required'),
    feePercentage: z.coerce.number().int().min(1, 'Fee percentage must be at least 1'),
    minimumFee: z.coerce.number().positive('Minimum fee must be greater than zero'),
    legalActionCapPercentage: z.coerce.number().int().min(1, 'Legal-action cap must be at least 1'),
    paymentAuthorizationState: z.enum(PAYMENT_AUTHORIZATION_STATES),
    termsVersion: z.string().trim().min(1, 'Terms version is required'),
  })
  .refine(
    value => value.legalActionCapPercentage >= value.feePercentage,
    'Legal-action cap must be greater than or equal to the agreed fee percentage'
  );

type ParsedAgreement = z.output<typeof saveClaimEscalationAgreementSchema>;
type AgreementScope = Readonly<{
  claimId: string;
  userId: string;
  branchId: string | null;
  tenantId: string;
}>;
type LockedClaim = { category: string | null; id: string; userId: string };

// db-access-guard: tenant-scoped -- reason: the staff case-change scope carries tenant, branch and assignee.
async function lockAssignedClaim(tx: TenantTransaction, scope: AgreementScope) {
  const [claim] = await tx
    .select({ category: claims.category, id: claims.id, userId: claims.userId })
    .from(claims)
    .where(buildStaffCaseChangeWhere(scope))
    // Locked: a reassignment that commits first is seen here and refused.
    .for('no key update')
    .limit(1);
  return claim ?? null;
}

/**
 * A keyed request with invalid terms: once the locked assignment admits the actor, a key already
 * used for other input answers as reused (as the reservation-first helper did); otherwise the
 * validation error stands. Writes nothing.
 */
async function keyRefusalBeforeValidation(
  authority: TenantAuthority,
  scope: AgreementScope,
  deps: CaseWriteDeps
): Promise<EscalationAgreementResult | null> {
  if (!deps.replay || !scope.claimId.trim()) return null;
  return withTenantAuthority(authority, async tx => {
    const claim = await lockAssignedClaim(tx, scope);
    if (!claim) return null;
    return peekCaseWriteKey<EscalationAgreementResult>(
      tx,
      { tenantId: scope.tenantId, userId: scope.userId },
      deps.replay
    );
  });
}

/** Upserts the agreement for the locked claim and records its event; the claim gates it first. */
async function writeAgreement(
  tx: TenantTransaction,
  input: { claim: LockedClaim; data: ParsedAgreement; actorId: string; tenantId: string }
): Promise<EscalationAgreementResult> {
  const { claim, data: terms, actorId, tenantId } = input;
  const commercialScopeFailure = buildCommercialHandlingScopeFailure({
    claimCategory: claim.category,
    fallbackError:
      'This matter cannot move into success-fee handling under the current launch scope.',
  });
  if (commercialScopeFailure) return commercialScopeFailure;

  const now = new Date();
  const decisionReason = terms.decisionReason.trim();
  const minimumFee = terms.minimumFee.toFixed(2);
  const agreementWhere = withTenant(
    tenantId,
    claimEscalationAgreements.tenantId,
    eq(claimEscalationAgreements.claimId, terms.claimId)
  );
  const [existingAgreement] = await tx
    .select({ signedAt: claimEscalationAgreements.signedAt })
    .from(claimEscalationAgreements)
    .where(agreementWhere)
    .limit(1);
  const signedAt = existingAgreement ? (existingAgreement.signedAt ?? now) : now;
  const fields = {
    acceptedAt: now,
    acceptedById: actorId,
    decisionNextStatus: terms.decisionNextStatus,
    decisionReason,
    feePercentage: terms.feePercentage,
    legalActionCapPercentage: terms.legalActionCapPercentage,
    minimumFee,
    paymentAuthorizationState: terms.paymentAuthorizationState,
    signedAt,
    signedByUserId: claim.userId,
    termsVersion: terms.termsVersion,
    updatedAt: now,
  };
  if (existingAgreement) {
    await tx.update(claimEscalationAgreements).set(fields).where(agreementWhere);
  } else {
    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    await tx.insert(claimEscalationAgreements).values({
      ...fields,
      id: crypto.randomUUID(),
      tenantId,
      claimId: terms.claimId,
      createdAt: now,
    });
  }

  const agreement = {
    claimId: terms.claimId,
    decisionNextStatus: terms.decisionNextStatus,
    decisionReason,
    feePercentage: terms.feePercentage,
    legalActionCapPercentage: terms.legalActionCapPercentage,
    minimumFee,
    paymentAuthorizationState: terms.paymentAuthorizationState,
  };
  // Explicit fields: the transaction is not carried in a spread object.
  await recordEscalationAgreementEvent({
    claimId: agreement.claimId,
    decisionNextStatus: agreement.decisionNextStatus,
    decisionReason: agreement.decisionReason,
    feePercentage: agreement.feePercentage,
    legalActionCapPercentage: agreement.legalActionCapPercentage,
    minimumFee: agreement.minimumFee,
    paymentAuthorizationState: agreement.paymentAuthorizationState,
    now,
    session: { user: { id: actorId, role: 'staff' } },
    tenantId,
    tx: tx as DomainEventTx,
  });
  return {
    success: true,
    data: buildEscalationAgreementSnapshot({
      ...agreement,
      acceptedAt: now,
      signedAt,
      termsVersion: terms.termsVersion,
    }),
  };
}

export async function saveClaimEscalationAgreementCore(
  params: SaveClaimEscalationAgreementInput & {
    authority: TenantAuthority | null;
    requestHeaders?: Headers;
    session: ClaimsSession | null;
  },
  deps: CaseWriteDeps = {}
): Promise<EscalationAgreementResult> {
  const { authority, session } = params;
  // Actor, branch and tenant come from the authority principal; the session must match it.
  const bound = resolveBoundClaimPrincipal(authority, session);
  if (!authority || bound?.principal.role !== 'staff') {
    return { success: false, error: 'Unauthorized' };
  }
  const actor = { id: bound.principal.userId, role: 'staff' as const };
  const { tenantId } = bound;
  const scopeFor = (claimId: string): AgreementScope => ({
    claimId,
    userId: actor.id,
    branchId: bound.principal.branchId,
    tenantId,
  });
  const replayActor = { tenantId, userId: actor.id };

  try {
    const parsed = saveClaimEscalationAgreementSchema.safeParse(params);
    if (!parsed.success) {
      const rawClaimId = typeof params.claimId === 'string' ? params.claimId.trim() : '';
      const keyRefusal = await keyRefusalBeforeValidation(authority, scopeFor(rawClaimId), deps);
      return (
        keyRefusal ?? {
          success: false,
          error: parsed.error.issues[0]?.message ?? 'Invalid escalation agreement',
        }
      );
    }

    let replayed = false;
    const result = await withTenantAuthority(authority, async tx => {
      const claim = await lockAssignedClaim(tx, scopeFor(parsed.data.claimId));
      if (!claim) return { success: false, error: STAFF_SCOPE_ACCESS_DENIED_ERROR };

      // The key's owner is resolved after the assignment lock and before any business write.
      const key = await beginCaseWriteKey<EscalationAgreementResult>(tx, replayActor, deps.replay);
      if (key.done) {
        replayed = key.replayed;
        return key.result;
      }
      const outcome = await writeAgreement(tx, {
        claim,
        data: parsed.data,
        actorId: actor.id,
        tenantId,
      });
      return finishCaseWriteKey(tx, key.key, outcome, outcome);
    });

    if (result.success && result.data && !replayed && deps.logAuditEvent) {
      await deps.logAuditEvent({
        actorId: actor.id,
        actorRole: actor.role,
        authority,
        action: 'claim.commercial_terms_saved',
        entityType: 'claim',
        entityId: parsed.data.claimId,
        metadata: {
          acceptedAt: result.data.acceptedAt,
          decisionNextStatus: result.data.decisionNextStatus,
          decisionReason: result.data.decisionReason,
          decisionType: 'accepted',
          feePercentage: result.data.feePercentage,
          legalActionCapPercentage: result.data.legalActionCapPercentage,
          minimumFee: result.data.minimumFee,
          paymentAuthorizationState: result.data.paymentAuthorizationState,
          signedAt: result.data.signedAt,
          termsVersion: result.data.termsVersion,
        },
        headers: params.requestHeaders,
      });
    }

    return result;
  } catch (error) {
    // A keyed write that failed after its key was taken rolls back both; return its own refusal.
    if (error instanceof CaseWriteRollback) return error.outcome as EscalationAgreementResult;
    console.error('Failed to save claim escalation agreement:', error);
    return { success: false, error: 'Failed to save claim escalation agreement' };
  }
}
