import { createHash, timingSafeEqual } from 'node:crypto';
import postgres from 'postgres';
import { resolveAdminConnectionConfig } from './admin-connection-config';
import * as probe from './admin-connection-probe';
import { createPilotRoleConnection } from './pilot-role-connection';
import { RELEASE_POSTGRES_MAJOR } from './release-postgres-version';

// prettier-ignore
export type AdminConnectionAuthority = Readonly<{ environmentClass: 'local_scratch' | 'supabase_direct'; receiptSha256: string; endpointSha256: string; caSha256: string; expectedRolsuper: boolean; expectedRolbypassrls: boolean }>;
type Reserved = postgres.ReservedSql<Record<never, never>>;
type Options = postgres.Options<Record<never, never>>;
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
  policy: probe.ServerPolicy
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
  let preflight: probe.AdminConnectionProbe | undefined;
  try {
    if (signal.aborted) throw ABORT;
    sql = postgres(options);
    reserved = await race(sql.reserve());
    phase = 1;
    preflight = await race(probe.probeAdminConnection(reserved, options, authority));
    code = probe.classifyAdminConnection(preflight, kind, policy);
    if (!code && !signal.aborted) {
      phase = 2;
      await race(operation(reserved, signal));
      phase = 3;
      const postflight = await race(probe.probeAdminConnection(reserved, options, authority));
      code = probe.classifyAdminConnection(postflight, kind, policy, preflight.pid);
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

export type PilotRoleTransaction = postgres.TransactionSql;
let pilotRoleCommandPool: postgres.Sql | undefined;

function beginPilotRoleTransaction<T>(work: (tx: PilotRoleTransaction) => Promise<T>) {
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
  return pilotRoleCommandPool.begin(work);
}

export const { withPilotRoleCommandConnection, pilotRoleSqlState } = createPilotRoleConnection(
  beginPilotRoleTransaction,
  postgres.PostgresError
);
