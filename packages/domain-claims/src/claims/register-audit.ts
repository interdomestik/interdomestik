import { auditLog } from '@interdomestik/database';
import { randomUUID } from 'node:crypto';
import type { LockedRegister } from './case-register-access';
import type { caseAuthorityScopes } from './outward-action-requirements';

type AuthorityKind = keyof typeof caseAuthorityScopes;

type Subject = { entityId: string; claimId: string };
/**
 * Each action names the only metadata it may carry: the claim id and an enumerated label, never
 * text, names, party data or document contents (R-26, R-35).
 */
type RegisterAuditEvent = Subject &
  (
    | {
        action: 'claim_correspondence.recorded';
        entityType: 'claim_correspondence';
        detail: { direction: 'outbound' | 'inbound' };
      }
    | {
        action: 'claim_correspondence.follow_up_set';
        entityType: 'claim_correspondence';
        detail?: undefined;
      }
    | {
        action: 'claim_authority.granted';
        entityType: 'claim_authority';
        detail: { kind: AuthorityKind };
      }
    | { action: 'claim_authority.revoked'; entityType: 'claim_authority'; detail?: undefined }
    | {
        action: 'claim_information_request.created';
        entityType: 'claim_information_request';
        detail?: undefined;
      }
  );

/** Audit rows of the authority commands (ids and kind only); each returns the command success. */
export async function auditAuthorityGranted(
  context: LockedRegister,
  authorityId: string,
  input: { claimId: string; kind: AuthorityKind }
) {
  await insertRegisterAudit(context, {
    action: 'claim_authority.granted',
    entityType: 'claim_authority',
    entityId: authorityId,
    claimId: input.claimId,
    detail: { kind: input.kind },
  });
  return { ok: true, authorityId } as const;
}

export async function auditAuthorityRevoked(
  context: LockedRegister,
  authorityId: string,
  input: { claimId: string }
) {
  await insertRegisterAudit(context, {
    action: 'claim_authority.revoked',
    entityType: 'claim_authority',
    entityId: authorityId,
    claimId: input.claimId,
  });
  return { ok: true, authorityId } as const;
}

/** Each action's metadata is built from its allowed fields only; nothing is spread. */
function metadataOf(event: RegisterAuditEvent): Record<string, string> {
  switch (event.action) {
    case 'claim_correspondence.recorded':
      return { claimId: event.claimId, direction: event.detail.direction };
    case 'claim_authority.granted':
      return { claimId: event.claimId, kind: event.detail.kind };
    default:
      return { claimId: event.claimId };
  }
}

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
    metadata: metadataOf(event),
  });
}
