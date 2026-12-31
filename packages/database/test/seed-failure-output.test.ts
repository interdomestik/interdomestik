import assert from 'node:assert/strict';
import test from 'node:test';
import { reportSeedFailure } from '../src/seed-first-build/cli';
import { SeedRunFailure } from '../src/seed-first-build/codes';

const marker = 'private_seed_fixture_value';

function captureFailure(cause: unknown) {
  const errors: string[] = [];
  reportSeedFailure(new SeedRunFailure('seed', cause), {
    log: () => assert.fail('Failure must go to stderr'),
    error: line => errors.push(line),
  });
  return errors;
}

test('seed failures report only safe PostgreSQL fields from nested causes', () => {
  const driver = Object.assign(new Error(marker), {
    code: '23503',
    table_name: 'claim_authorities',
    constraint_name: 'claim_authorities_evidence_document_fk',
    detail: marker,
  });
  const queryFailure = new Error(`Failed query with params: ${marker}`, { cause: driver });
  assert.deepEqual(captureFailure(queryFailure), [
    'SEED_FAILED stage=seed sqlstate=23503 table=claim_authorities constraint=claim_authorities_evidence_document_fk',
  ]);
});

test('seed failures omit hostile PostgreSQL fields and fields that are absent', () => {
  for (const [cause, suffix] of [
    [{ code: `23503\n${marker}`, table_name: marker, constraint_name: marker }, ''],
    [
      { code: '23503', table_name: `${marker}\n`, constraint_name: `https://${marker}` },
      ' sqlstate=23503',
    ],
    [
      { code: '23503', table_name: 'claim_authorities', constraint_name: marker.repeat(5) },
      ' sqlstate=23503 table=claim_authorities',
    ],
    [new Error(marker), ''],
  ] as const) {
    assert.deepEqual(captureFailure(cause), [`SEED_FAILED stage=seed${suffix}`]);
  }
});
