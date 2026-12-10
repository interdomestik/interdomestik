import { sql } from 'drizzle-orm';

// Owner rule 2026-12-09: vehicle transition evidence fixes the exact claim-document version the
// staff member reviewed. The database guard (0122_office_vehicle_transition_evidence.sql) records
// 'document-sha256:<digest>' in reference_id when the proof is inserted; the transition reader and
// the staff reads recompute the digest from the current document row. Any change to the document's
// frozen storage coordinates or recorded file facts therefore invalidates the proof until a new
// review is attested. The two renderings must stay identical; the PostgreSQL command proof
// exercises both together. Literal names keep this text usable in the legacy transition reader.
export function claimDocumentVersionReferenceSql() {
  return sql.raw(`('document-sha256:' || encode(sha256(convert_to(jsonb_build_array(
    "claim_documents"."id", "claim_documents"."tenant_id", "claim_documents"."claim_id",
    "claim_documents"."bucket", "claim_documents"."file_path", "claim_documents"."file_type",
    "claim_documents"."file_size", "claim_documents"."name", "claim_documents"."category"::text,
    "claim_documents"."classification", "claim_documents"."uploaded_by", "claim_documents"."created_at"
  )::text, 'UTF8')), 'hex'))`);
}
