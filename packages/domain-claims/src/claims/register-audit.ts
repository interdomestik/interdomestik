import { auditLog } from '@interdomestik/database';
import { randomUUID } from 'node:crypto';
import type { LockedRegister } from './case-register-access';

type RegisterAuditEvent = {
  action:
    | 'claim_correspondence.recorded'
    | 'claim_correspondence.follow_up_set'
    | 'claim_authority.granted'
    | 'claim_authority.revoked';
  entityType: 'claim_correspondence' | 'claim_authority';
  entityId: string;
  claimId: string;
  /** Short enumerated labels only (direction, kind): never text, names or document contents. */
  detail?: Record<string, string>;
};

/**
 * One audit row for a case-register write. The caller writes it inside the same tenant
 * transaction as the change, only when the change took effect (never for a replay or a refusal),
 * and the metadata holds ids and enumerated labels only (R-26, R-35).
 */
export async function insertRegisterAudit(
  { tx, tenantId, actorId, actorRole }: LockedRegister,
  event: RegisterAuditEvent
) {
  // db-access-guard: tenant-scoped -- reason: the row repeats the locked tenant and actor.
  await tx.insert(auditLog).values({
    id: randomUUID(),
    tenantId,
    actorId,
    actorRole: actorRole ?? null,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId,
    metadata: { claimId: event.claimId, ...event.detail },
  });
}
