import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { RELEASE_PROOF_POSTGRES_VERSION } from '../release-postgres-version';
import {
  executor,
  markerPattern,
  refuse,
  scratchPrefix,
  shaPattern,
  type ResetApproval,
  type ResetBinding,
} from './contract';

const scratchUrl = new RegExp(
  String.raw`^postgresql://postgres:[a-f0-9]{48}@127\.0\.0\.1:([1-9]\d{0,4})/(${scratchPrefix}_[a-f0-9]{12})$`,
  'u'
);

export function requireResetBinding(binding: ResetBinding, approved: ResetBinding) {
  if (
    binding.ref !== 'refs/heads/main' ||
    binding.ref !== approved.ref ||
    binding.sha.length !== 40 ||
    !shaPattern.test(binding.sha) ||
    binding.sha !== approved.sha
  )
    refuse('BINDING_REFUSED');
}

export function requireScratchUrl(url: string, marker: string) {
  const target = scratchUrl.exec(url);
  if (
    !target?.[0] ||
    target[0] !== url ||
    Number(target[1]) > 65535 ||
    marker.length !== 48 ||
    !markerPattern.test(marker) ||
    Object.keys(process.env).some(name => name.startsWith('PG'))
  )
    refuse('DISPOSABLE_REFUSED');
  return target[2];
}

type Target = Pick<ResetApproval, 'marker' | 'databaseOid'> & { database: string };

export async function requireScratchSession(sql: Session, target: Target, expectedPid?: number) {
  const [state] = await sql<{ allowed: boolean; pid: number }[]>`
    SELECT pg_catalog.pg_backend_pid()::int AS pid,
      pg_catalog.current_setting('server_version_num')::int = ${RELEASE_PROOF_POSTGRES_VERSION}
      AND pg_catalog.current_database() = ${target.database}
      AND current_user = ${executor} AND current_user = session_user
      AND pg_catalog.current_setting('interdomestik.fixture_marker', true) = ${target.marker}
      AND pg_catalog.current_setting('session_replication_role') = 'origin'
      AND pg_catalog.current_setting('transaction_read_only') = 'off'
      AND NOT pg_catalog.pg_is_in_recovery()
      AND pg_catalog.inet_client_addr() IS NOT NULL
      AND NOT coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl
        WHERE pid = pg_catalog.pg_backend_pid()), true)
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_database d JOIN pg_catalog.pg_roles r
        ON d.datdba = r.oid WHERE d.oid::text = ${target.databaseOid}
        AND d.datname = pg_catalog.current_database() AND r.rolname = current_user
        AND r.rolcanlogin AND NOT r.rolsuper) AS allowed`;
  if (state?.allowed !== true) refuse('DISPOSABLE_REFUSED');
  if (expectedPid !== undefined && expectedPid !== state.pid) refuse('SESSION_REFUSED');
  return state.pid;
}

export async function requireResetIsolation(sql: Session) {
  await sql`SELECT pg_catalog.pg_stat_clear_snapshot()`;
  const [state] = await sql<{ clear: boolean }[]>`
    SELECT pg_catalog.pg_has_role(current_user,'pg_read_all_stats','USAGE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_stat_activity s WHERE s.pid <> pg_catalog.pg_backend_pid()
          AND (s.datname IS NULL OR s.datname = pg_catalog.current_database())
          AND (s.backend_type IS NULL OR s.backend_type IN ('client backend','walsender')
            OR (s.datname = pg_catalog.current_database()
              AND s.backend_type LIKE 'logical replication%')))
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_prepared_xacts WHERE database = pg_catalog.current_database())
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_subscription WHERE pid IS NOT NULL) AS clear`;
  if (state?.clear !== true) refuse('SESSION_REFUSED');
}

export async function boundResetTransaction(sql: Session) {
  await sql`SET LOCAL search_path = pg_catalog`;
  await sql`SET LOCAL lock_timeout = '5s'`;
  await sql`SET LOCAL statement_timeout = '45s'`;
  await sql`SET LOCAL transaction_timeout = '180s'`;
  await sql`SET LOCAL idle_in_transaction_session_timeout = '45s'`;
  await sql`SET LOCAL synchronous_commit = on`;
  await sql`SET LOCAL row_security = off`;
  const [lock] = await sql<{ locked: boolean }[]>`
    SELECT pg_catalog.pg_try_advisory_xact_lock(673167055, -773281837) AS locked`;
  if (lock?.locked !== true) refuse('LOCK_REFUSED');
}

export async function acknowledgeResetCommit(send: () => PromiseLike<{ command: string }>) {
  const receipt = await Promise.resolve()
    .then(send)
    .catch(() => refuse('COMMIT_UNCERTAIN'));
  if (receipt.command !== 'COMMIT') refuse('COMMIT_UNCERTAIN');
}

export async function withResetCommitOutcome<T>(
  work: (commit: typeof acknowledgeResetCommit) => Promise<T>
): Promise<T> {
  let commitSent = false;
  try {
    return await work(send =>
      acknowledgeResetCommit(() => {
        commitSent = true;
        return send();
      })
    );
  } catch (error) {
    if (commitSent) refuse('COMMIT_UNCERTAIN');
    throw error;
  }
}
