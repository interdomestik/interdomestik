import { and, claimDocuments, claims, eq, type TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { gt, isNotNull, isNull, or, sql } from 'drizzle-orm';

import { isVehicleTransitionEvidenceCategory } from '../claims/transition-evidence';
import { claimDocumentVersionReferenceSql } from '../claims/transition-evidence-document-digest';
import {
  readVehicleEvidenceAuthority,
  vehicleCaseScope,
} from './vehicle-transition-evidence-scope';

export async function hasVehicleEvidenceDocument(
  tx: TenantTransaction,
  tenantId: string,
  { claimId, documentId }: { claimId: string; documentId: string }
): Promise<boolean> {
  const target = and(eq(claimDocuments.claimId, claimId), eq(claimDocuments.id, documentId));
  const [document] = await tx
    .select({ id: claimDocuments.id })
    .from(claimDocuments)
    .where(withTenant(tenantId, claimDocuments.tenantId, target))
    .limit(1);
  return Boolean(document);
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
  const actor = readVehicleEvidenceAuthority(authority, false);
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
