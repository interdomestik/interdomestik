import { randomUUID } from 'node:crypto';

import {
  and,
  auditLog,
  claimDocuments,
  claimTransitionEvidence,
  eq,
  type TenantTransaction,
} from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';

import { claimDocumentVersionReferenceSql } from '../claims/transition-evidence-document-digest';
import {
  vehicleTransitionEvidenceInput,
  vehicleTransitionEvidenceKinds,
  type VehicleTransitionEvidenceKind,
} from './vehicle-transition-evidence-input';
import {
  readVehicleEvidenceAuthority,
  scopedVehicleCase,
} from './vehicle-transition-evidence-scope';

const denied = { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' } as const;

export type VehicleEvidenceItem = {
  id: string;
  kind: VehicleTransitionEvidenceKind;
  documentId: string;
  // True when the reviewed document no longer has the version that was attested. The transition
  // reader already ignores such a proof; staff must invalidate it and attest a new review.
  stale: boolean;
};

type CommandOutcome =
  | { success: true; data: { evidenceId: string; claimId: string } }
  | { success: false; error: 'VEHICLE_EVIDENCE_REFUSED' | 'VEHICLE_EVIDENCE_WRITE_FAILED' };

function vehicleEvidenceScope(tenantId: string, claimId: string) {
  return and(
    eq(claimTransitionEvidence.tenantId, tenantId),
    eq(claimTransitionEvidence.claimId, claimId),
    inArray(claimTransitionEvidence.evidenceType, [...vehicleTransitionEvidenceKinds]),
    or(
      isNull(claimTransitionEvidence.accessTenantId),
      eq(claimTransitionEvidence.accessTenantId, tenantId)
    )
  );
}

// Compares the reference recorded at review with the current document version (no document = stale).
function reviewedVersionIsCurrent() {
  return sql<boolean>`(${claimTransitionEvidence.referenceId} is not distinct from ${claimDocumentVersionReferenceSql()})`;
}

function joinReviewedDocument() {
  return and(
    eq(claimDocuments.id, claimTransitionEvidence.sourceDocumentId),
    eq(claimDocuments.tenantId, claimTransitionEvidence.tenantId),
    eq(claimDocuments.claimId, claimTransitionEvidence.claimId)
  );
}

function requirePersistedRow(rows: readonly { id: string }[]) {
  if (rows.length !== 1) throw new Error('VEHICLE_EVIDENCE_PERSISTENCE_REFUSED');
  return rows[0].id;
}

async function recordEvidence(
  tx: TenantTransaction,
  tenantId: string,
  actorId: string,
  input: { claimId: string; documentId: string; kind: VehicleTransitionEvidenceKind }
) {
  const [document] = await tx
    .select({ id: claimDocuments.id })
    .from(claimDocuments)
    .where(
      and(
        eq(claimDocuments.id, input.documentId),
        eq(claimDocuments.tenantId, tenantId),
        eq(claimDocuments.claimId, input.claimId),
        gt(claimDocuments.fileSize, 0),
        isNotNull(claimDocuments.createdAt),
        sql`public.claim_document_provenance_ok(${claimDocuments.tenantId}, ${claimDocuments.claimId}, ${claimDocuments.id})`,
        or(isNull(claimDocuments.accessTenantId), eq(claimDocuments.accessTenantId, tenantId))
      )
    )
    .limit(1);
  if (!document) return null;
  const [prior] = await tx
    .select({
      id: claimTransitionEvidence.id,
      documentId: claimTransitionEvidence.sourceDocumentId,
      current: reviewedVersionIsCurrent(),
    })
    .from(claimTransitionEvidence)
    .leftJoin(claimDocuments, joinReviewedDocument())
    .where(
      and(
        vehicleEvidenceScope(tenantId, input.claimId),
        eq(claimTransitionEvidence.evidenceType, input.kind),
        ne(claimTransitionEvidence.evidenceStatus, 'revoked')
      )
    )
    .limit(1);

  // A replay needs the same document at the version already attested. A stale proof stays in place
  // until it is explicitly invalidated: no overwrite and no silent re-review.
  if (prior) {
    return prior.documentId === document.id && prior.current
      ? { id: prior.id, replay: true }
      : null;
  }
  const status = input.kind === 'service_consent' ? 'signed' : 'reviewed';
  // The runtime role is allowed to name only these columns, including when other columns default.
  const rows = await tx.execute<{ id: string }>(sql`
    insert into public.claim_transition_evidence
      (id, tenant_id, claim_id, source_document_id, evidence_type, evidence_status, recorded_by_id)
    values (${randomUUID()}, ${tenantId}, ${input.claimId}, ${document.id}, ${input.kind}, ${status}, ${actorId})
    returning id
  `);
  return { id: requirePersistedRow(rows), replay: false };
}

async function invalidateEvidence(
  tx: TenantTransaction,
  tenantId: string,
  claimId: string,
  evidenceId: string
) {
  const [prior] = await tx
    .select({ id: claimTransitionEvidence.id, status: claimTransitionEvidence.evidenceStatus })
    .from(claimTransitionEvidence)
    .where(and(vehicleEvidenceScope(tenantId, claimId), eq(claimTransitionEvidence.id, evidenceId)))
    .limit(1);
  if (!prior) return null;
  if (prior.status === 'revoked') return { id: prior.id, replay: true };
  const rows = await tx
    .update(claimTransitionEvidence)
    .set({ evidenceStatus: 'revoked', updatedAt: new Date() })
    .where(
      and(
        vehicleEvidenceScope(tenantId, claimId),
        eq(claimTransitionEvidence.id, evidenceId),
        ne(claimTransitionEvidence.evidenceStatus, 'revoked')
      )
    )
    .returning({ id: claimTransitionEvidence.id });
  return { id: requirePersistedRow(rows), replay: false };
}

export async function writeVehicleTransitionEvidence(
  authority: TenantAuthority | null,
  input: unknown
): Promise<CommandOutcome> {
  const parsed = vehicleTransitionEvidenceInput.safeParse(input);
  if (!parsed.success) return denied;
  const command = parsed.data;
  const actor = readVehicleEvidenceAuthority(authority, command.action === 'invalidate');
  if (!authority || !actor) return denied;

  try {
    // The principal context sets the actor identity the database guard reads.
    return await withPrincipalTenantContext(authority, async tx => {
      if (!(await scopedVehicleCase(tx, actor, command.claimId, true))) return denied;
      const { tenantId, principal } = actor;
      const result =
        command.action === 'record'
          ? await recordEvidence(tx, tenantId, principal.userId, command)
          : await invalidateEvidence(tx, tenantId, command.claimId, command.evidenceId);
      if (!result) return denied;
      if (!result.replay) {
        const rows = await tx
          .insert(auditLog)
          .values({
            id: randomUUID(),
            tenantId,
            actorId: principal.userId,
            actorRole: principal.role,
            action:
              command.action === 'record'
                ? 'claim.vehicle_transition_evidence_recorded'
                : 'claim.vehicle_transition_evidence_revoked',
            entityType: 'claim',
            entityId: command.claimId,
            metadata:
              command.action === 'record'
                ? { evidenceId: result.id, kind: command.kind }
                : { evidenceId: result.id },
          })
          .returning({ id: auditLog.id });
        requirePersistedRow(rows);
      }
      return { success: true, data: { evidenceId: result.id, claimId: command.claimId } };
    });
  } catch {
    return { success: false, error: 'VEHICLE_EVIDENCE_WRITE_FAILED' };
  }
}

export async function readAssignedVehicleTransitionEvidence({
  authority,
  claimId,
}: {
  authority: TenantAuthority | null;
  claimId: string;
}): Promise<readonly VehicleEvidenceItem[]> {
  const actor = readVehicleEvidenceAuthority(authority, false);
  if (!authority || !actor) return [];
  return withTenantAuthority(authority, async tx => {
    if (!(await scopedVehicleCase(tx, actor, claimId))) return [];
    const rows = await tx
      .select({
        id: claimTransitionEvidence.id,
        kind: claimTransitionEvidence.evidenceType,
        documentId: claimTransitionEvidence.sourceDocumentId,
        current: reviewedVersionIsCurrent(),
      })
      .from(claimTransitionEvidence)
      .leftJoin(claimDocuments, joinReviewedDocument())
      .where(
        and(
          vehicleEvidenceScope(actor.tenantId, claimId),
          ne(claimTransitionEvidence.evidenceStatus, 'revoked')
        )
      );
    return rows.flatMap(row =>
      row.documentId && (row.kind === 'service_consent' || row.kind === 'vehicle_valuation_delta')
        ? [{ id: row.id, documentId: row.documentId, kind: row.kind, stale: !row.current }]
        : []
    );
  });
}
