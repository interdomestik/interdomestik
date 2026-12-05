import assert from 'node:assert/strict';
assert.ok(process.env.VITEST, 'B2a projections require the test runner');

/** Only the semantic source fields used by the rehearsal commands. */
export const listProjection = [
  'id',
  'tenant_id',
  'legal_entity_id',
  'origin',
  'source_key',
  'sponsor_id',
  'term_id',
  'contract_year_id',
  'commercial_revision',
  'upload_key',
  'upload_position',
  'upload_list_count',
  'upload_fingerprint',
  'canonicalization_version',
  'digest',
  'row_count',
  'submitted_by',
  'verified_by',
  'decision',
  'decided_by',
  'decided_at',
  'decided_digest',
]
  .map(column => 'source_list.' + column)
  .join(',');
