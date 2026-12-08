import { reportServerError } from '@interdomestik/domain-communications/server-error';
import {
  and,
  auditLog,
  claimRecoveryNoFeeEvidence,
  claims,
  eq,
  type TenantTransaction,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { nanoid } from 'nanoid';
import { z } from 'zod';

import { resolveClaimStatusActor } from '../claims/status-actor';
import { buildScopedStaffClaimWhere } from './scope';
import { NO_FEE_EVIDENCE_REASON_CODES, type NoFeeEvidenceReasonCode } from './types';

export const saveNoFeeEvidenceInputSchema = z.strictObject({
  claimId: z.string().min(1).max(128),
  reasonCode: z.enum(NO_FEE_EVIDENCE_REASON_CODES),
});

export type SaveNoFeeEvidenceInput = z.input<typeof saveNoFeeEvidenceInputSchema>;

/** The only projection of no-fee evidence returned to staff: what was recorded and when. */
export type NoFeeEvidenceReadBack = {
  reasonCode: NoFeeEvidenceReasonCode;
  documentedAt: string;
};

export type SaveNoFeeEvidenceResult =
  | { ok: true; evidence: NoFeeEvidenceReadBack }
  | { ok: false; code: 'forbidden_role' | 'invalid_input' | 'not_found' | 'transaction_failed' };

type StaffActor = Readonly<{ id: string; branchId: string | null; tenantId: string }>;

/** Staff only; the actor, tenant and branch come from the session-bound authority principal. */
function resolveStaffActor(authority: TenantAuthority): StaffActor | null {
  try {
    const actor = resolveClaimStatusActor(authority);
    return actor?.kind === 'staff' ? actor : null;
  } catch {
    return null;
  }
}

/** Tenant, branch and staff scope of the claim, narrowed to the claim's assigned staff member. */
function assignedClaimWhere(actor: StaffActor, claimId: string) {
  return and(
    buildScopedStaffClaimWhere({
      role: 'staff',
      tenantId: actor.tenantId,
      claimId,
      userId: actor.id,
      branchId: actor.branchId,
    }),
    eq(claims.staffId, actor.id)
  );
}

/**
 * Locks the claim first, as the decision and status writers do (claim, agreement, no-fee
 * evidence), then rechecks the locked row: same claim, same tenant, assigned to the actor and,
 * for branch staff, in the actor's branch.
 */
async function lockAssignedClaim(tx: TenantTransaction, actor: StaffActor, claimId: string) {
  // db-access-guard: tenant-scoped -- reason: the staff scope carries tenant, branch and claim predicates.
  const [claim] = await tx
    .select({
      id: claims.id,
      tenantId: claims.tenantId,
      branchId: claims.branchId,
      staffId: claims.staffId,
    })
    .from(claims)
    .where(assignedClaimWhere(actor, claimId))
    .for('no key update')
    .limit(1);
  if (!claim) return null;
  const inBranch = actor.branchId === null || claim.branchId === actor.branchId;
  const matches =
    claim.id === claimId &&
    claim.tenantId === actor.tenantId &&
    claim.staffId === actor.id &&
    inBranch;
  return matches ? claim : null;
}

async function saveInTransaction(
  tx: TenantTransaction,
  actor: StaffActor,
  input: z.output<typeof saveNoFeeEvidenceInputSchema>
): Promise<SaveNoFeeEvidenceResult> {
  const claim = await lockAssignedClaim(tx, actor, input.claimId);
  if (!claim) return { ok: false, code: 'not_found' };

  // db-access-guard: tenant-scoped -- reason: tenant and claim come from the locked claim.
  const [previous] = await tx
    .select({ reasonCode: claimRecoveryNoFeeEvidence.reasonCode })
    .from(claimRecoveryNoFeeEvidence)
    .where(
      withTenant(
        actor.tenantId,
        claimRecoveryNoFeeEvidence.tenantId,
        eq(claimRecoveryNoFeeEvidence.claimId, claim.id)
      )
    )
    .for('update')
    .limit(1);

  const now = new Date();
  // db-access-guard: tenant-scoped -- reason: tenantId and claimId are written into the no-fee evidence key.
  const [evidence] = await tx
    .insert(claimRecoveryNoFeeEvidence)
    .values({
      id: crypto.randomUUID(),
      tenantId: actor.tenantId,
      claimId: claim.id,
      reasonCode: input.reasonCode,
      reason: null,
      documentedById: actor.id,
      documentedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [claimRecoveryNoFeeEvidence.tenantId, claimRecoveryNoFeeEvidence.claimId],
      set: {
        reasonCode: input.reasonCode,
        reason: null,
        documentedById: actor.id,
        documentedAt: now,
        updatedAt: now,
      },
    })
    .returning({
      reasonCode: claimRecoveryNoFeeEvidence.reasonCode,
      documentedAt: claimRecoveryNoFeeEvidence.documentedAt,
    });
  if (!evidence) throw new Error('No-fee evidence upsert returned no row');

  // db-access-guard: tenant-scoped -- reason: the audit row commits or rolls back with the evidence write.
  await tx.insert(auditLog).values({
    id: nanoid(),
    tenantId: actor.tenantId,
    actorId: actor.id,
    actorRole: 'staff',
    action: 'claim.no_fee_evidence_saved',
    entityType: 'claim',
    entityId: claim.id,
    metadata: {
      reasonCode: evidence.reasonCode,
      previousReasonCode: previous?.reasonCode ?? null,
    },
    createdAt: now,
  });

  return {
    ok: true,
    evidence: {
      reasonCode: evidence.reasonCode,
      documentedAt: evidence.documentedAt.toISOString(),
    },
  };
}

/**
 * Records why a case closes as resolved without a success fee. One tenant transaction: claim
 * lock and recheck, no-fee row lock, upsert (one row per claim) and the audit row. Any failure,
 * the audit insert included, rolls the whole write back.
 */
export async function saveNoFeeEvidenceCore(
  authority: TenantAuthority,
  input: unknown
): Promise<SaveNoFeeEvidenceResult> {
  const actor = resolveStaffActor(authority);
  if (!actor) return { ok: false, code: 'forbidden_role' };

  const parsed = saveNoFeeEvidenceInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid_input' };
  const normalized = { ...parsed.data, claimId: parsed.data.claimId.trim() };
  if (!normalized.claimId) return { ok: false, code: 'invalid_input' };

  try {
    return await withTenantAuthority(authority, tx => saveInTransaction(tx, actor, normalized));
  } catch (error) {
    reportServerError('No-fee evidence transaction failed', error);
    return { ok: false, code: 'transaction_failed' };
  }
}

/** Reason code and date of the recorded no-fee evidence, for the claim's assigned staff only. */
export async function readNoFeeEvidenceForAssignedStaff(
  authority: TenantAuthority,
  claimId: string
): Promise<NoFeeEvidenceReadBack | null> {
  const actor = resolveStaffActor(authority);
  if (!actor) return null;

  return withTenantAuthority(authority, async tx => {
    // db-access-guard: tenant-scoped -- reason: both tables are bound to the actor's tenant and assigned claim scope.
    const [row] = await tx
      .select({
        reasonCode: claimRecoveryNoFeeEvidence.reasonCode,
        documentedAt: claimRecoveryNoFeeEvidence.documentedAt,
      })
      .from(claimRecoveryNoFeeEvidence)
      .innerJoin(
        claims,
        and(
          eq(claims.id, claimRecoveryNoFeeEvidence.claimId),
          eq(claims.tenantId, claimRecoveryNoFeeEvidence.tenantId)
        )
      )
      .where(
        and(
          assignedClaimWhere(actor, claimId),
          withTenant(
            actor.tenantId,
            claimRecoveryNoFeeEvidence.tenantId,
            eq(claimRecoveryNoFeeEvidence.claimId, claimId)
          )
        )
      )
      .limit(1);
    if (!row) return null;
    return { reasonCode: row.reasonCode, documentedAt: row.documentedAt.toISOString() };
  });
}
