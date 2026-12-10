import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const tag = '0122_office_vehicle_transition_evidence';
const migration = () => readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), 'utf8');
const insertColumns =
  'id, tenant_id, claim_id, evidence_type, evidence_status, recorded_by_id, source_document_id';

test('vehicle writer preserves lock-only id UPDATE and grants only named witness/revoke columns', () => {
  const sql = migration();
  assert.ok(sql.includes("'GRANT SELECT, UPDATE (id) ON public.claim_transition_evidence TO %I'"));
  assert.ok(
    sql.includes(
      `'GRANT SELECT, INSERT (${insertColumns}), UPDATE (id, evidence_status) ON public.claim_transition_evidence TO %I'`
    )
  );
  assert.doesNotMatch(sql, /DROP TRIGGER|DISABLE TRIGGER|NO FORCE ROW LEVEL SECURITY/u);
  // The runtime role holds no UPDATE(updated_at): the guard stamps the timestamp itself.
  assert.doesNotMatch(sql, /UPDATE \([^)]*updated_at[^)]*\) ON public\.claim_transition_evidence/u);
  assert.match(sql, /NEW\.updated_at := clock_timestamp\(\);/u);
  assert.match(sql, /split_part\(definition, old_grant, 3\) <> ''/u);
  assert.match(sql, /after_routine\.oid, after_routine\.proowner, after_routine\.proacl/u);
});

test('vehicle runtime guard refuses other kinds, status pairs, actor scope and unfinished documents', () => {
  const sql = migration();
  for (const literal of [
    "NEW.evidence_type = 'vehicle_valuation_delta' AND NEW.evidence_status = 'reviewed'",
    "NEW.evidence_type = 'service_consent' AND NEW.evidence_status = 'signed'",
    "U&'\\0009\\000A\\000B\\000C\\000D\\0020\\00A0\\1680\\2000\\2001\\2002\\2003\\2004\\2005\\2006\\2007\\2008\\2009\\200A\\2028\\2029\\202F\\205F\\3000\\FEFF'",
    ") COLLATE pg_catalog.\"C\") IN ('vehicle', 'vehicle_damage', 'car_damage')",
    "actor_role IS DISTINCT FROM 'staff'",
    'NEW.recorded_by_id IS DISTINCT FROM actor',
    'NEW.recorded_by_id IS DISTINCT FROM case_row."staffId"',
    'd.file_size > 0 AND d.created_at IS NOT NULL',
    'public.claim_document_provenance_ok(d.tenant_id, d.claim_id, d.id)',
    'd.tenant_id = NEW.tenant_id AND d.claim_id = NEW.claim_id',
    "NEW.evidence_status IS DISTINCT FROM 'revoked'",
    "OLD.evidence_status = 'revoked'",
    "actor_role IN ('admin', 'tenant_admin')",
    "to_jsonb(NEW) - ARRAY['evidence_status', 'updated_at']",
    "NEW.reference_id := 'document-sha256:' || encode(sha256(convert_to(jsonb_build_array(",
    'NEW.reference_id IS NOT NULL',
    'document_row.file_path, document_row.file_type, document_row.file_size, document_row.name,',
    "CASE TG_OP WHEN 'INSERT' THEN 'claim.vehicle_transition_evidence_recorded'",
    "ELSE 'claim.vehicle_transition_evidence_revoked' END,",
    "IF TG_WHEN = 'AFTER' THEN",
    'AFTER INSERT OR UPDATE ON public.claim_transition_evidence',
  ])
    assert.ok(sql.includes(literal), literal);
  assert.doesNotMatch(sql, /ADD COLUMN|CREATE TABLE/u);
  assert.doesNotMatch(sql, /actor_role IN \([^)]*branch_manager/u);
  assert.match(sql, /SECURITY INVOKER SET search_path = pg_catalog, pg_temp/u);
});

test('vehicle evidence relation is forced and the provisioner asserts its own force flag', () => {
  const sql = migration();
  assert.match(sql, /^ALTER TABLE public\.claim_transition_evidence FORCE ROW LEVEL SECURITY;$/mu);
  assert.match(
    sql,
    /AND c\.relrowsecurity AND c\.relforcerowsecurity AND c\.relowner = owner_oid/u
  );
});

test('a covered document fact change persistently revokes and audits the active vehicle proof', () => {
  const sql = migration();
  for (const literal of [
    'CREATE FUNCTION public.vehicle_transition_document_change_fn() RETURNS trigger',
    'LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp',
    'AFTER UPDATE OF id, tenant_id, claim_id, bucket, file_path, file_type, file_size, name, category,',
    'classification, uploaded_by, created_at ON public.claim_documents',
    'EXECUTE FUNCTION public.vehicle_transition_document_change_fn();',
    "e.evidence_type IN ('vehicle_valuation_delta', 'service_consent')",
    "'reason', 'source_document_changed'",
    "'office_vehicle_transition_document_change'",
  ])
    assert.ok(sql.includes(literal), literal);
  // The provisioner refuses to grant the writer unless the invalidation trigger is installed.
  assert.match(sql, /dt\.tgname = 'office_vehicle_transition_document_change'/u);
  assert.match(sql, /'@DOCUMENT_GUARD_SHA256@'/u);
});

test('vehicle SQL migration is appended once and never rewrites historical evidence', () => {
  const journal = JSON.parse(
    readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')
  );
  assert.deepEqual(
    journal.entries
      .filter((entry: { tag: string }) => entry.tag === tag)
      .map((entry: { idx: number }) => entry.idx),
    [122]
  );
  // The only evidence UPDATE is the document-change invalidation trigger; no historical row is rewritten.
  const writes = migration().match(
    /(?:DELETE FROM|UPDATE|TRUNCATE) public\.claim_transition_evidence/gu
  );
  assert.deepEqual(writes, ['UPDATE public.claim_transition_evidence']);
  assert.ok(
    migration()
      .slice(migration().indexOf('CREATE FUNCTION public.vehicle_transition_document_change_fn'))
      .includes('UPDATE public.claim_transition_evidence AS e')
  );
});
