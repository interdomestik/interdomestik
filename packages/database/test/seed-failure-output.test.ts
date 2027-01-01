import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { reportSeedFailure } from '../src/seed-first-build/cli';
import { SeedRunFailure } from '../src/seed-first-build/codes';

const marker = 'private_seed_fixture_value';

function driverError(fields: Partial<postgres.PostgresError>): postgres.PostgresError {
  // postgres.js constructs this error from the fields of a PostgreSQL ErrorResponse.
  return Reflect.construct(postgres.PostgresError, [
    { message: marker, severity: 'ERROR', ...fields },
  ]);
}

function captureFailure(cause: unknown) {
  const errors: string[] = [];
  reportSeedFailure(new SeedRunFailure('seed', cause), {
    log: () => assert.fail('Failure must go to stderr'),
    error: line => errors.push(line),
  });
  return errors;
}

test('seed failures report only the SQLSTATE from a nested driver error', () => {
  const driver = driverError({
    code: '23503',
    table_name: 'claim_authorities',
    constraint_name: marker,
    detail: marker,
  });
  const queryFailure = new Error(`Failed query with params: ${marker}`, { cause: driver });
  assert.deepEqual(captureFailure(queryFailure), ['SEED_FAILED stage=seed sqlstate=23503']);
});

test('seed failures omit table and constraint names outside the diagnostic contract', () => {
  for (const table_name of [marker, `${marker}\n`, undefined]) {
    const cause = driverError({ code: '42P01', table_name, constraint_name: marker });
    assert.deepEqual(captureFailure(cause), ['SEED_FAILED stage=seed sqlstate=42P01']);
  }
});

test('seed failures omit absent or malformed driver codes and ordinary error codes', () => {
  const causes = [
    new Error(marker),
    Object.assign(new Error(marker), { code: 'EPIPE' }),
    Object.assign(new Error(marker), { code: '23503', severity: 'ERROR' }),
    driverError({ code: '23503', severity: undefined }),
    { code: '23503' },
    ...[undefined, 'ABCDE', 'EPIPE', '2350', '23503\n', `23503\n${marker}`, marker].map(code =>
      driverError({ code, table_name: 'claim_authorities' })
    ),
  ];
  for (const cause of causes) {
    assert.deepEqual(captureFailure(cause), ['SEED_FAILED stage=seed']);
  }
});

test('seed failures print only the code value that was checked', () => {
  let reads = 0;
  const cause = Object.assign(new Error(marker), { name: 'PostgresError', severity: 'ERROR' });
  Object.defineProperty(cause, 'code', { get: () => (reads++ === 0 ? '23503' : marker) });
  assert.deepEqual(captureFailure(cause), ['SEED_FAILED stage=seed sqlstate=23503']);
});

test('seed failures keep the stage when an error refuses to be read', () => {
  for (const field of ['name', 'severity', 'code', 'cause']) {
    const cause = Object.assign(new Error(marker), { name: 'PostgresError', severity: 'ERROR' });
    Object.defineProperty(cause, field, {
      get: () => {
        throw new Error(marker);
      },
    });
    assert.deepEqual(captureFailure(cause), ['SEED_FAILED stage=seed']);
  }
});
