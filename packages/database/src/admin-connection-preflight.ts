import { createHash, timingSafeEqual } from 'node:crypto';
import postgres from 'postgres';
import { resolveAdminConnectionConfig } from './admin-connection-config';
import { probeAdminConnection, type AdminConnectionProbe } from './admin-connection-probe';
import {
  isReleasePostgresVersion,
  isReleaseProofPostgresVersion,
  RELEASE_POSTGRES_MAJOR,
} from './release-postgres-version';

// prettier-ignore
export type AdminConnectionAuthority = Readonly<{ environmentClass: 'local_scratch' | 'supabase_direct'; receiptSha256: string; endpointSha256: string; caSha256: string; expectedRolsuper: boolean; expectedRolbypassrls: boolean }>;
type Reserved = postgres.ReservedSql<Record<never, never>>;
type Options = postgres.Options<Record<never, never>>;
type ServerPolicy = 'release' | 'proof';
const ABORT = Symbol('abort');
const HEX = /^[a-f0-9]{64}$/;
const alphabetic = (left: string, right: string) => left.localeCompare(right);

function fail(code: string, cleanup = false) {
  const cleanupCode = cleanup && code !== 'ADMIN_DB_PREFLIGHT_CLEANUP_FAILED';
  const error = cleanupCode
    ? { code, cleanup_code: 'ADMIN_DB_PREFLIGHT_CLEANUP_FAILED' }
    : { code };
  return Object.freeze({ ok: false as const, error: Object.freeze(error) });
}
function digestMatches(value: string, expected: string): boolean {
  if (!HEX.test(expected)) return false;
  return timingSafeEqual(createHash('sha256').update(value).digest(), Buffer.from(expected, 'hex'));
}
function authorityMatches(options: Options, kind: string, authority: AdminConnectionAuthority) {
  const keys = Object.keys(authority).sort(alphabetic).join(',');
  const ssl = options.ssl && typeof options.ssl === 'object' ? options.ssl : undefined;
  // prettier-ignore
  const receipt = { environmentClass: authority.environmentClass, endpointSha256: authority.endpointSha256, caSha256: authority.caSha256, expectedRolsuper: authority.expectedRolsuper, expectedRolbypassrls: authority.expectedRolbypassrls };
  return (
    keys === `${Object.keys(receipt).sort(alphabetic).join(',')},receiptSha256` &&
    digestMatches(JSON.stringify(receipt), authority.receiptSha256) &&
    authority.environmentClass === kind &&
    digestMatches(`${String(options.host)}:${String(options.port)}`, authority.endpointSha256) &&
    digestMatches(ssl && 'ca' in ssl ? String(ssl.ca) : '', authority.caSha256)
  );
}
function classify(
  row: AdminConnectionProbe,
  kind: string,
  policy: ServerPolicy,
  expectedPid?: number
): string | null {
  if (!row.identity_ok) return 'ADMIN_DB_PREFLIGHT_IDENTITY_REJECTED';
  if (!row.owner_ok || !row.role_ok) return 'ADMIN_DB_PREFLIGHT_ROLE_REJECTED';
  if (!row.state_ok) return 'ADMIN_DB_PREFLIGHT_STATE_REJECTED';
  if (row.tls !== (kind === 'supabase_direct')) return 'ADMIN_DB_PREFLIGHT_TRANSPORT_REJECTED';
  const acceptsVersion =
    policy === 'proof' || kind === 'local_scratch'
      ? isReleaseProofPostgresVersion
      : isReleasePostgresVersion;
  if (!acceptsVersion(row.server_version_num)) return 'ADMIN_DB_PREFLIGHT_VERSION_REJECTED';
  if (expectedPid && row.pid !== expectedPid) return 'ADMIN_DB_PREFLIGHT_SESSION_CHANGED';
  return null;
}
function caughtCode(error: unknown, phase: number): string {
  if (error === ABORT) return 'ADMIN_DB_PREFLIGHT_ABORTED';
  return phase === 2 ? 'ADMIN_DB_PREFLIGHT_OPERATION_FAILED' : 'ADMIN_DB_PREFLIGHT_CONNECT_FAILED';
}
async function withServerPolicy(
  env: Readonly<Record<string, unknown>>,
  nowEpochMs: number,
  signal: AbortSignal,
  authority: AdminConnectionAuthority,
  operation: (sql: Reserved, signal: AbortSignal) => Promise<void>,
  policy: ServerPolicy
) {
  const resolved = resolveAdminConnectionConfig(env, nowEpochMs);
  if (!resolved.ok) return fail('ADMIN_DB_PREFLIGHT_CONFIG_REJECTED');
  const kind = resolved.config.toJSON().endpoint_class;
  const options = resolved.config.toPostgresOptions();
  if (!authorityMatches(options, kind, authority))
    return fail('ADMIN_DB_PREFLIGHT_AUTHORITY_REJECTED');
  let sql: ReturnType<typeof postgres> | undefined;
  let reserved: Reserved | undefined;
  let closePromise: Promise<void> | undefined;
  let cleanupFailed = false;
  let aborted = false;
  let closed = false;
  let phase = 0;
  // prettier-ignore
  const closeOnce = () => (closePromise ??= (async () => { try { reserved?.release(); } catch { cleanupFailed = true; } try { await sql?.end({ timeout: 1 }); } catch { cleanupFailed = true; } })());
  let resolveAbort!: (value: typeof ABORT) => void;
  // prettier-ignore
  const abort = new Promise<typeof ABORT>(resolve => { resolveAbort = resolve; });
  const onAbort = () => {
    if (closed) return;
    aborted = true;
    resolveAbort(ABORT);
    void closeOnce();
  };
  const race = async <T>(promise: Promise<T>): Promise<T> => {
    // prettier-ignore
    const outcome = await Promise.race([promise.then(value => ({ value }), error => ({ error })), abort]);
    if (outcome === ABORT) throw ABORT;
    if ('error' in outcome) throw outcome.error;
    return outcome.value;
  };
  signal.addEventListener('abort', onAbort, { once: true });
  let code: string | null = null;
  let preflight: AdminConnectionProbe | undefined;
  try {
    if (signal.aborted) throw ABORT;
    sql = postgres(options);
    reserved = await race(sql.reserve());
    phase = 1;
    preflight = await race(probeAdminConnection(reserved, options, authority));
    code = classify(preflight, kind, policy);
    if (!code && !signal.aborted) {
      phase = 2;
      await race(operation(reserved, signal));
      phase = 3;
      const postflight = await race(probeAdminConnection(reserved, options, authority));
      code = classify(postflight, kind, policy, preflight.pid);
    }
    if (signal.aborted) throw ABORT;
  } catch (error) {
    code = caughtCode(error, phase);
  } finally {
    await closeOnce();
    closed = true;
    signal.removeEventListener('abort', onAbort);
  }
  if (aborted) code = 'ADMIN_DB_PREFLIGHT_ABORTED';
  if (code) return fail(code, cleanupFailed);
  if (cleanupFailed) return fail('ADMIN_DB_PREFLIGHT_CLEANUP_FAILED');
  // prettier-ignore
  return Object.freeze({ ok: true as const, summary: Object.freeze({ contract_version: 'admin_connection_preflight_v1' as const, endpoint_class: kind, session_reserved: true as const, identity_verified: true as const, database_owner_verified: true as const, writable_primary_verified: true as const, transport_verified: kind === 'local_scratch' ? ('loopback_plaintext' as const) : ('explicit_ca_hostname_verified' as const), server_major: RELEASE_POSTGRES_MAJOR, operation_completed: true as const }) });
}
type PreflightArgs = [
  env: Readonly<Record<string, unknown>>,
  nowEpochMs: number,
  signal: AbortSignal,
  authority: AdminConnectionAuthority,
  operation: (sql: Reserved, signal: AbortSignal) => Promise<void>,
];

export function withPreflightedAdminConnection(...args: PreflightArgs) {
  return withServerPolicy(...args, 'release');
}

export function withPreflightedPg17AdminConnection(...args: PreflightArgs) {
  return withServerPolicy(...args, 'proof');
}

// K1 uses its own capability login. Keep the role check and work on the same transaction.
let pilotRoleCommandPool: postgres.Sql | undefined;

function commandPool(): postgres.Sql | undefined {
  const connection = process.env.K1_ROLE_COMMAND_DATABASE_URL;
  if (!connection) return undefined;
  pilotRoleCommandPool ??= postgres(connection, {
    max: 1,
    prepare: false,
    debug: false,
    connect_timeout: 5,
    idle_timeout: 15,
    ssl: process.env.NODE_ENV === 'production' ? 'require' : undefined,
  });
  return pilotRoleCommandPool;
}

export async function withPilotRoleCommandConnection(
  readOnly: boolean,
  work: (tx: postgres.TransactionSql) => Promise<'applied' | 'inconclusive'>
) {
  const client = commandPool();
  if (!client) return undefined;
  return client.begin(async tx => {
    if (readOnly) await tx`SET TRANSACTION READ ONLY`;
    await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
    await tx`SET LOCAL statement_timeout = '8s'`;
    await tx`SET LOCAL lock_timeout = '2s'`;
    await tx`SET LOCAL idle_in_transaction_session_timeout = '10s'`;
    await tx`SET LOCAL synchronous_commit = on`;
    const [posture] = await tx<{ allowed: boolean }[]>`
      SELECT current_user = session_user AND rolcanlogin AND NOT
        (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
        AND pg_has_role('interdomestik_k1_role_call', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_role_owner', 'SET')
        AND NOT pg_has_role('interdomestik_k1_approval', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_approval', 'SET')
        AND NOT pg_has_role('interdomestik_k1_roster_call', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_roster_call', 'SET')
        AND NOT has_any_column_privilege('public."session"', 'SELECT, UPDATE')
        AND NOT has_any_column_privilege('public."user"', 'INSERT, UPDATE')
        AND NOT has_table_privilege('public.user_roles', 'INSERT, UPDATE, DELETE')
        AS allowed
      FROM pg_catalog.pg_roles WHERE rolname = current_user
    `;
    if (posture?.allowed !== true) return undefined;
    return work(tx);
  });
}

export function pilotRoleSqlState(error: unknown): string | undefined {
  return error instanceof postgres.PostgresError ? error.code : undefined;
}
