import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { DisposableClient } from '../../src/disposable-client';
import { runSequentially } from '../in-order';
import { ROLE } from '../../../../scripts/ci/runtime-attestation/a1-staging-authority.mjs';

export async function startPhaseLog(sql: DisposableClient) {
  const [{ file, size }] = await sql`SELECT file, (pg_stat_file(file)).size::text AS size
    FROM pg_current_logfile() AS file`;
  const offset = Number(size);
  assert.ok(file && Number.isSafeInteger(offset) && offset >= 0, 'phase log position unavailable');
  const witness = `SELECT 1 AS a1_recovery_${randomBytes(16).toString('hex')}`;
  await sql.unsafe(`${witness}_begin`);
  return { file, offset, witness };
}

type PhaseLog = Awaited<ReturnType<typeof startPhaseLog>>;

export async function readPhaseLog(
  sql: DisposableClient,
  { file, offset, witness }: PhaseLog,
  secret: string
) {
  const end = `${witness}_end`;
  await sql.unsafe(end);
  let phase: string | undefined;
  await runSequentially(Array.from({ length: 20 }), async () => {
    if (phase !== undefined) return;
    const [{ log }] = await sql`SELECT pg_read_file(${file}, ${offset},
      (pg_stat_file(${file})).size - ${offset}) AS log`;
    const finish = log.indexOf(end);
    if (finish >= 0) {
      const start = log.indexOf(`${witness}_begin`);
      assert.ok(
        start >= 0 && start < finish,
        'phase start witness missing from PostgreSQL server log'
      );
      const captured = log.slice(start, finish);
      assert.ok(!captured.includes(secret), 'cleartext in PostgreSQL server log');
      phase = captured;
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  assert.ok(phase !== undefined, 'phase end witness missing from PostgreSQL server log');
  return phase;
}

export async function checkPassword(
  sql: DisposableClient,
  secret: string,
  present: boolean,
  evidence: PhaseLog,
  statement = `CREATE ROLE ${ROLE}`
) {
  const [role] = await sql`SELECT rolpassword FROM pg_authid WHERE rolname = ${ROLE}`;
  assert.equal(Boolean(role), present);
  assert.equal(
    typeof role?.rolpassword === 'string' && role.rolpassword.startsWith('SCRAM-SHA-256$'),
    present
  );
  const [statements] =
    await sql`SELECT array_agg(query) AS queries FROM extensions.pg_stat_statements`;
  assert.equal(
    statements.queries.some((query: string) => query.includes(secret)),
    false,
    'cleartext in statement statistics'
  );
  const log = await readPhaseLog(sql, evidence, secret);
  assert.ok(log.includes(statement), 'phase statement missing from PostgreSQL server log');
}
