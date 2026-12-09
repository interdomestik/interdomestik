import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import { lockTransitionEvidence } from './transition-evidence-read';
import type { TransitionTx } from './transition-side-effects';

function readQuery() {
  const execute = vi.fn().mockResolvedValue([{ id: 'proof-1' }]);
  const rows = lockTransitionEvidence({ execute } as unknown as TransitionTx, {
    claimId: 'claim-1',
    tenantId: 'tenant-1',
  });
  const query = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  return { query, rows };
}

describe('transition evidence reader and the reviewed document version', () => {
  it('locks only proof rows still bound to the document version that was reviewed', async () => {
    const { query, rows } = readQuery();
    expect(await rows).toEqual([{ id: 'proof-1' }]);
    expect(query.params).toEqual(['tenant-1', 'claim-1']);
    const sql = query.sql.replaceAll(/\s+/gu, ' ');
    // The same claim, the same document, and only non-revoked rows are considered.
    expect(sql).toContain(
      'left join "claim_documents" on "claim_documents"."id" = "claim_transition_evidence"."source_document_id"'
    );
    expect(sql).toContain(
      'and "claim_documents"."claim_id" = "claim_transition_evidence"."claim_id"'
    );
    expect(sql).toContain('"claim_transition_evidence"."evidence_status" <> \'revoked\'');
    // A vehicle proof naming a document needs a reference equal to the digest of the current
    // document row; a changed or missing document therefore removes the proof from the transition.
    expect(sql).toContain(
      `"claim_transition_evidence"."reference_id" = ('document-sha256:' || encode(sha256(convert_to(jsonb_build_array(`
    );
    for (const column of [
      'id',
      'tenant_id',
      'claim_id',
      'bucket',
      'file_path',
      'file_type',
      'file_size',
      'name',
      'classification',
      'uploaded_by',
      'created_at',
    ])
      expect(sql).toContain(`"claim_documents"."${column}"`);
    expect(sql).toContain('"claim_documents"."category"::text');
  });

  it('refuses a vehicle proof that names a document without the matching reference', () => {
    const sql = readQuery().query.sql.replaceAll(/\s+/gu, ' ');
    expect(sql).toContain(
      `and ( "claim_transition_evidence"."source_document_id" is null or "claim_transition_evidence"."evidence_type" not in ('vehicle_valuation_delta', 'service_consent') or "claim_transition_evidence"."reference_id" = `
    );
  });

  it('keeps the existing row lock, ordering and access-tenant predicate', () => {
    const sql = readQuery().query.sql.replaceAll(/\s+/gu, ' ');
    expect(sql).toContain(
      'order by "claim_transition_evidence"."evidence_type" asc, "claim_transition_evidence"."recorded_at" desc, "claim_transition_evidence"."id" desc for update of "claim_transition_evidence"'
    );
    expect(sql).toContain(
      'coalesce("claim_transition_evidence"."access_tenant_id", "claim_transition_evidence"."tenant_id") = $1'
    );
  });
});
