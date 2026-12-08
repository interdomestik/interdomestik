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
 * idempotency helper stores (`commercial_action_idempotency`). The command looks it up and records
 * the outcome inside its own transaction, only after its locked assignment check admitted the
 * actor: a refused actor neither reserves a key nor reads a stored outcome, and the outcome
 * commits with the case write or not at all. Concurrent requests for one case serialize on the
 * case lock, so the second one replays the first one's outcome.
 */
export type CaseWriteReplay = Readonly<{
  action: string;
  idempotencyKey: string;
  requestFingerprintHash: string;
  /** The caller's refusals for a key reused with other input, or a reservation still pending. */
  reusedKey: Refusal;
  inProgress: Refusal;
}>;

export type CaseWriteDeps = ClaimsDeps & { replay?: CaseWriteReplay };

type ReplayActor = Readonly<{ tenantId: string; userId: string }>;

function reservationWhere(actor: ReplayActor, replay: CaseWriteReplay) {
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

/** The stored outcome (or a key-misuse refusal) for this key, or null to run the write. */
export async function lookupCaseWriteReplay<TResult>(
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
    .where(reservationWhere(actor, replay))
    .limit(1);
  if (!existing) return null;
  if (existing.requestFingerprintHash !== replay.requestFingerprintHash) return replay.reusedKey;
  if (existing.status !== 'completed') return replay.inProgress;
  return existing.responsePayload as TResult;
}

/** Records a successful outcome with the case write; throws (rolling it back) if the key is taken. */
export async function recordCaseWriteReplay(
  tx: TenantTransaction,
  actor: ReplayActor,
  replay: CaseWriteReplay | undefined,
  result: Record<string, unknown>
): Promise<void> {
  if (!replay) return;
  // db-access-guard: tenant-scoped -- reason: tenant and actor come from the bound principal.
  const [recorded] = await tx
    .insert(commercialActionIdempotency)
    .values({
      id: crypto.randomUUID(),
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      action: replay.action,
      idempotencyKey: replay.idempotencyKey,
      requestFingerprintHash: replay.requestFingerprintHash,
      responsePayload: result,
      status: 'completed',
    })
    .onConflictDoNothing()
    .returning({ id: commercialActionIdempotency.id });
  if (!recorded) throw new Error('Idempotency key is already reserved for a different scope.');
}
