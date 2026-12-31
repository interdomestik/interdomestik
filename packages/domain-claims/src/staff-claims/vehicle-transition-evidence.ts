import { withRefusalDetail } from '../refusal-detail';
import { randomUUID } from 'node:crypto';

import {
  and,
  claimDocuments,
  claimTransitionEvidence,
  claims,
  eq,
  type TenantTransaction,
} from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';

import { isVehicleTransitionEvidenceCategory } from '../claims/transition-evidence';
import { claimDocumentVersionReferenceSql } from '../claims/transition-evidence-document-digest';
import {
  vehicleTransitionEvidenceInput,
  vehicleTransitionEvidenceKinds,
  type VehicleTransitionEvidenceKind,
} from './vehicle-transition-evidence-input';
import {
  readVehicleEvidenceAuthority,
  scopedVehicleCase,
  vehicleCaseScope,
} from './vehicle-transition-evidence-scope';

const denied = { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' } as const;
const evidenceDenied = withRefusalDetail({ ...denied }, 'caseAdmitted', true as const);

export type VehicleEvidenceItem = {
  id: string;
  kind: VehicleTransitionEvidenceKind;
  // Null for an active row that names no document (recorded before 0122): it cannot be verified.
  documentId: string | null;
  // True when the row is not verifiable: its document is missing or no longer has the version that
  // was attested. The transition reader ignores such a proof; staff must invalidate it and attest
  // a new review.
  stale: boolean;
};

type CommandOutcome =
  | { success: true; data: { evidenceId: string; claimId: string } }
  | (typeof denied & { caseAdmitted?: true; refusedDocumentId?: string })
  | { success: false; error: 'VEHICLE_EVIDENCE_WRITE_FAILED' };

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

// Compares the reference recorded at review with the current document version. A row without a
// document or without a recorded reference is never current.
function reviewedVersionIsCurrent() {
  return sql<boolean>`(${claimDocuments.id} is not null and ${claimTransitionEvidence.referenceId} = ${claimDocumentVersionReferenceSql()})`;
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
  input: {
    claimId: string;
    documentId: string;
    documentVersion: string;
    kind: VehicleTransitionEvidenceKind;
  }
) {
  // Hold the document shared so the guard reads the same version through commit.
  const [document] = await tx
    .select({ id: claimDocuments.id, version: sql<string>`${claimDocumentVersionReferenceSql()}` })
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
    .limit(1)
    .for('share');
  if (!document) return withRefusalDetail({ ...denied }, 'refusedDocumentId', input.documentId);
  if (document.version !== input.documentVersion) return evidenceDenied;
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
      : evidenceDenied;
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
    .set({ evidenceStatus: 'revoked' })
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
    return await withPrincipalTenantContext(authority, async tx => {
      if (!(await scopedVehicleCase(tx, actor, command.claimId, true))) return denied;
      const { tenantId, principal } = actor;
      const result =
        command.action === 'record'
          ? await recordEvidence(tx, tenantId, principal.userId, command)
          : await invalidateEvidence(tx, tenantId, command.claimId, command.evidenceId);
      if (!result) return evidenceDenied;
      if ('success' in result) return result;
      return { success: true, data: { evidenceId: result.id, claimId: command.claimId } };
    });
  } catch {
    return { success: false, error: 'VEHICLE_EVIDENCE_WRITE_FAILED' };
  }
}

type VehicleEvidenceActor = NonNullable<ReturnType<typeof readVehicleEvidenceAuthority>>;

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
    // One statement: the assignment, branch, submitted-claim and vehicle predicates are part of the
    // evidence read, so a reassignment between two statements cannot disclose a former assignee's view.
    const rows = await tx
      .select({
        id: claimTransitionEvidence.id,
        kind: claimTransitionEvidence.evidenceType,
        documentId: claimTransitionEvidence.sourceDocumentId,
        category: claims.category,
        current: reviewedVersionIsCurrent(),
      })
      .from(claimTransitionEvidence)
      .innerJoin(
        claims,
        and(
          eq(claims.id, claimTransitionEvidence.claimId),
          eq(claims.tenantId, claimTransitionEvidence.tenantId),
          vehicleCaseScope(actor, claimId)
        )
      )
      .leftJoin(claimDocuments, joinReviewedDocument())
      .where(
        and(
          vehicleEvidenceScope(actor.tenantId, claimId),
          ne(claimTransitionEvidence.evidenceStatus, 'revoked')
        )
      );
    return rows.flatMap(row =>
      isVehicleTransitionEvidenceCategory(row.category) &&
      (row.kind === 'service_consent' || row.kind === 'vehicle_valuation_delta')
        ? [{ id: row.id, documentId: row.documentId, kind: row.kind, stale: !row.current }]
        : []
    );
  });
}

export type VehicleEvidenceCandidate = { id: string; name: string; version: string };

const candidateDocumentLimit = 200;

// The documents the staff member may attest, each with the name shown and the version the command
// will compare, read in ONE scoped statement: the name and the digest come from the same row
// version, so a change between two reads cannot attach a newer digest to an older view. A document
// that cannot be a witness (empty, unfinished, noncanonical) is absent.
export async function readAssignedVehicleCandidateDocuments({
  authority,
  claimId,
}: {
  authority: TenantAuthority | null;
  claimId: string;
}): Promise<readonly VehicleEvidenceCandidate[]> {
  const actor: VehicleEvidenceActor | null = readVehicleEvidenceAuthority(authority, false);
  if (!authority || !actor) return [];
  return withTenantAuthority(authority, async tx => {
    const rows = await tx
      .select({
        id: claimDocuments.id,
        name: claimDocuments.name,
        category: claims.category,
        version: sql<string>`${claimDocumentVersionReferenceSql()}`,
      })
      .from(claimDocuments)
      .innerJoin(
        claims,
        and(
          eq(claims.id, claimDocuments.claimId),
          eq(claims.tenantId, claimDocuments.tenantId),
          vehicleCaseScope(actor, claimId)
        )
      )
      .where(
        and(
          eq(claimDocuments.tenantId, actor.tenantId),
          eq(claimDocuments.claimId, claimId),
          gt(claimDocuments.fileSize, 0),
          isNotNull(claimDocuments.createdAt),
          sql`public.claim_document_provenance_ok(${claimDocuments.tenantId}, ${claimDocuments.claimId}, ${claimDocuments.id})`,
          or(
            isNull(claimDocuments.accessTenantId),
            eq(claimDocuments.accessTenantId, actor.tenantId)
          )
        )
      )
      .orderBy(sql`${claimDocuments.createdAt} desc nulls last`, claimDocuments.id)
      .limit(candidateDocumentLimit);
    return rows
      .filter(row => isVehicleTransitionEvidenceCategory(row.category))
      .map(row => ({ id: row.id, name: row.name, version: row.version }));
  });
}
