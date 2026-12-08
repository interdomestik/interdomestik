import {
  and,
  commercialActionIdempotency,
  eq,
  type TenantTransaction,
} from '@interdomestik/database';
import { withTenant } from '@interdomestik/database/tenant-security';

import type { ClaimsDeps } from '../claims/types';

type Refusal = Readonly<{ success: false; error: string; code?: string }>;

/**
 * An idempotency key for a staff case write, in the shape the web action's commercial-action
 * idempotency helper stores (`commercial_action_idempotency`, unique on action and key). The
 * command takes the key inside its own transaction, after its locked assignment check and before
 * any business write: a refused actor neither reserves a key nor reads a stored outcome, the
 * outcome commits with the case write or not at all, and a write that fails rolls both back.
 * Concurrent requests with one key wait on the key's unique index; the loser then sees the
 * winner's committed outcome and answers as the helper did.
 */
export type CaseWriteReplay = Readonly<{
  action: string;
  idempotencyKey: string;
  requestFingerprintHash: string;
  /** The helper's refusals: the key is another actor's or tenant's, reused for other input, or pending. */
  scopeConflict: Refusal;
  reusedKey: Refusal;
  inProgress: Refusal;
}>;

export type CaseWriteDeps = ClaimsDeps & { replay?: CaseWriteReplay };

type ReplayActor = Readonly<{ tenantId: string; userId: string }>;
type TakenKey = Readonly<{ actor: ReplayActor; reservationId: string }>;

export type CaseWriteKeyStart<TResult> =
  | { done: true; replayed: boolean; result: TResult | Refusal }
  | { done: false; key: TakenKey | null };

/** Thrown to roll back a keyed write that failed: its key and its writes go together. */
export class CaseWriteRollback extends Error {
  constructor(readonly outcome: Readonly<{ success: boolean; error?: string }>) {
    super('Case write refused after its key was taken');
    this.name = 'CaseWriteRollback';
  }
}

function ownReservationWhere(actor: ReplayActor, replay: CaseWriteReplay) {
  return withTenant(
    actor.tenantId,
    commercialActionIdempotency.tenantId,
    and(
      eq(commercialActionIdempotency.actorUserId, actor.userId),
      eq(commercialActionIdempotency.action, replay.action),
      eq(commercialActionIdempotency.idempotencyKey, replay.idempotencyKey)
    )
  );
}

/** The actor's own stored outcome or refusal for this key; null when the actor has none. */
export async function peekCaseWriteKey<TResult>(
  tx: TenantTransaction,
  actor: ReplayActor,
  replay: CaseWriteReplay | undefined
): Promise<TResult | Refusal | null> {
  if (!replay) return null;
  // db-access-guard: tenant-scoped -- reason: tenant, actor, action and key predicates.
  const [existing] = await tx
    .select({
      requestFingerprintHash: commercialActionIdempotency.requestFingerprintHash,
      responsePayload: commercialActionIdempotency.responsePayload,
      status: commercialActionIdempotency.status,
    })
    .from(commercialActionIdempotency)
    .where(ownReservationWhere(actor, replay))
    .limit(1);
  if (!existing) return null;
  if (existing.requestFingerprintHash !== replay.requestFingerprintHash) return replay.reusedKey;
  if (existing.status !== 'completed') return replay.inProgress;
  return existing.responsePayload as TResult;
}

/**
 * Takes the key for this write, or answers without writing: a stored outcome replays; a key held
 * by another actor or tenant is a scope conflict; other input on the actor's own key is reuse.
 */
export async function beginCaseWriteKey<TResult>(
  tx: TenantTransaction,
  actor: ReplayActor,
  replay: CaseWriteReplay | undefined
): Promise<CaseWriteKeyStart<TResult>> {
  if (!replay) return { done: false, key: null };
  // db-access-guard: tenant-scoped -- reason: tenant and actor come from the bound principal.
  const [taken] = await tx
    .insert(commercialActionIdempotency)
    .values({
      id: crypto.randomUUID(),
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      action: replay.action,
      idempotencyKey: replay.idempotencyKey,
      requestFingerprintHash: replay.requestFingerprintHash,
      responsePayload: {},
      status: 'pending',
    })
    .onConflictDoNothing()
    .returning({ id: commercialActionIdempotency.id });
  if (taken) return { done: false, key: { actor, reservationId: taken.id } };

  const own = await peekCaseWriteKey<TResult>(tx, actor, replay);
  if (!own) return { done: true, replayed: false, result: replay.scopeConflict };
  const replayed = own !== replay.reusedKey && own !== replay.inProgress;
  return { done: true, replayed, result: own };
}

/** Completes the key with the write's outcome, or rolls both back when the write failed. */
export async function finishCaseWriteKey<TResult extends { success: boolean; error?: string }>(
  tx: TenantTransaction,
  key: TakenKey | null,
  outcome: TResult,
  stored: Record<string, unknown>
): Promise<TResult> {
  if (!key) return outcome;
  if (!outcome.success) throw new CaseWriteRollback(outcome);
  // db-access-guard: tenant-scoped -- reason: the reservation id and tenant from this transaction.
  await tx
    .update(commercialActionIdempotency)
    .set({ responsePayload: stored, status: 'completed', updatedAt: new Date() })
    .where(
      withTenant(
        key.actor.tenantId,
        commercialActionIdempotency.tenantId,
        eq(commercialActionIdempotency.id, key.reservationId)
      )
    );
  return outcome;
}
