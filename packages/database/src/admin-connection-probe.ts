import {
  isReleasePostgresVersion,
  isReleaseProofPostgresVersion,
} from './release-postgres-version';

type Options = Readonly<{ username?: string; database?: string }>;
// prettier-ignore
export type AdminConnectionProbe = Record<'identity_ok' | 'owner_ok' | 'role_ok' | 'state_ok' | 'tls', boolean> & { pid: number; server_version_num: number };
type ProbeQuery = (
  query: TemplateStringsArray,
  ...params: (string | boolean)[]
) => Promise<AdminConnectionProbe[]>;
type ExpectedRole = Readonly<{ expectedRolsuper: boolean; expectedRolbypassrls: boolean }>;
export type ServerPolicy = 'release' | 'proof';
const APPLICATION = 'interdomestik_admin_config_v1';

export function classifyAdminConnection(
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

export async function probeAdminConnection(
  sql: ProbeQuery,
  options: Options,
  authority: ExpectedRole
) {
  const rows = await sql`
    SELECT pg_backend_pid()::int AS pid,
      session_user = current_user AND current_user = ${String(options.username)}
        AND current_database() = ${String(options.database)}
        AND current_setting('application_name') = ${APPLICATION} AS identity_ok,
      (SELECT d.datdba = r.oid FROM pg_database d JOIN pg_roles r
        ON r.rolname = current_user WHERE d.datname = current_database()) AS owner_ok,
      (SELECT r.rolcanlogin AND NOT r.rolreplication
        AND r.rolsuper = ${authority.expectedRolsuper}
        AND r.rolbypassrls = ${authority.expectedRolbypassrls}
        FROM pg_roles r WHERE r.rolname = current_user)
        AND current_user <> ALL(ARRAY['anon','authenticated','service_role',
          'interdomestik_runtime_rls','interdomestik_rls_test']::name[])
        AND has_database_privilege(current_user, current_database(), 'CONNECT')
        AND has_database_privilege(current_user, current_database(), 'CREATE')
        AND has_database_privilege(current_user, current_database(), 'TEMP') AS role_ok,
      NOT pg_is_in_recovery() AND current_setting('transaction_read_only') = 'off'
        AND current_setting('default_transaction_read_only') = 'off' AS state_ok,
      COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS tls,
      current_setting('server_version_num')::int AS server_version_num
  `;
  if (!rows[0]) throw new Error('PROBE_EMPTY');
  return rows[0];
}
