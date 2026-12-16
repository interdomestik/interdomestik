import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { RELEASE_PROOF_POSTGRES_VERSION } from '../release-postgres-version';
import {
  executor,
  markerPattern,
  refuse,
  ResetFault,
  scratchPrefix,
  shaPattern,
  type ResetApproval,
  type ResetBinding,
} from './contract';

type ProtectedConnection = Readonly<{
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ca: string;
}>;

function protectedConnectionOptions(connection: ProtectedConnection, onclose: () => void) {
  const { host, port, database, username, password, ca } = connection;
  return {
    host,
    port,
    database,
    username,
    password,
    ssl: { ca, servername: host, rejectUnauthorized: true },
    max: 1,
    prepare: false,
    fetch_types: false,
    connect_timeout: 10,
    max_lifetime: 0,
    debug: false,
    onnotice: () => {},
    onclose,
    connection: {
      application_name: 'ida_a1_staging_reset',
      search_path: 'pg_catalog',
      statement_timeout: 15000,
      idle_in_transaction_session_timeout: 15000,
    },
  };
}

type DriverQuery = {
  handler: (query: DriverQuery) => void;
  reject: (error: ResetFault) => void;
};

/** Runs work on one direct TLS session after the caller's admission checks. */
export async function withProtectedResetSession<T>(
  connection: ProtectedConnection,
  createClient: (
    options: ReturnType<typeof protectedConnectionOptions>
  ) => Pick<Session, 'unsafe' | 'reserve' | 'end'>,
  work: (sql: Session) => Promise<T>
): Promise<T> {
  let lost = false;
  const client = createClient(
    protectedConnectionOptions(connection, () => {
      lost = true;
    })
  );

  function guardQuery<Q>(query: Q): Q {
    // postgres.js 3.4.9 executes lazy queries through this handler. Check here even if
    // the query was built before the socket closed, preserving query modifiers and helpers.
    const pending = query as Q & DriverQuery;
    const send = pending.handler;
    if (typeof send !== 'function' || typeof pending.reject !== 'function') refuse('SESSION_REFUSED');
    pending.handler = statement => {
      if (lost) statement.reject(new ResetFault('SESSION_REFUSED'));
      else send(statement);
    };
    return query;
  }

  try {
    // Complete startup with an empty protocol message, without SQL or type discovery.
    await client.unsafe('').simple();
    if (lost) refuse('SESSION_REFUSED');
    const session = await client.reserve();
    if (lost) refuse('SESSION_REFUSED');
    const unsafe = (...args: Parameters<Session['unsafe']>) => guardQuery(session.unsafe(...args));
    const guarded = new Proxy(session, {
      apply(target, receiver, args) {
        const query = Reflect.apply(target, receiver, args);
        return Array.isArray(args[0]?.raw) ? guardQuery(query) : query;
      },
      get(target, property, receiver) {
        return property === 'unsafe' ? unsafe : Reflect.get(target, property, receiver);
      },
    });
    try {
      return await work(guarded);
    } finally {
      if (!lost) session.release();
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}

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
}

export async function lockResetTransaction(sql: Session) {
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

export type ProtectedTarget = Readonly<{
  database: string;
  databaseOid: string;
  systemIdentifier: string;
  timeline: number;
  executor: Readonly<{ name: string; oid: string }>;
  reader: Readonly<{ name: string; oid: string }>;
}>;

type Backend = Readonly<{ pid: number; backendStart: string }>;

export async function requireProtectedSession(
  sql: Session,
  target: ProtectedTarget,
  mode: 'executor' | 'reader',
  previous?: Backend
): Promise<Backend> {
  const role = target[mode];
  const reader = mode === 'reader';
  const [state] = await sql<(Backend & { allowed: boolean })[]>`
    SELECT a.pid, (extract(epoch FROM a.backend_start)::numeric)::text AS "backendStart",
      current_user = session_user AND current_user::text = ${role.name} AND r.oid::text = ${role.oid}
      AND r.rolcanlogin AND NOT r.rolsuper AND r.rolbypassrls
      AND (${reader} OR (r.rolcreaterole AND d.datdba = r.oid))
      AND (NOT ${reader} OR (NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
        AND r.oid <> d.datdba
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_roles reachable WHERE reachable.oid <> r.oid
          AND pg_catalog.pg_has_role(r.oid,reachable.oid,'SET'))
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members m
          WHERE m.member = r.oid AND m.admin_option)
        AND NOT pg_catalog.pg_has_role(r.oid,${target.executor.oid}::oid,'USAGE')
        AND NOT pg_catalog.has_database_privilege(r.oid,d.oid,'CREATE,TEMP')
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_namespace n
          WHERE n.nspname !~ '^pg_' AND pg_catalog.has_schema_privilege(r.oid,n.oid,'CREATE'))
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n
          ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
          AND CASE WHEN c.relkind = 'S' THEN pg_catalog.has_sequence_privilege(r.oid,c.oid,'USAGE,UPDATE')
            WHEN c.relkind IN ('r','p','v','f','m') THEN
              pg_catalog.has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
              OR pg_catalog.has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE,REFERENCES')
            ELSE false END)))
      AND pg_catalog.current_setting('server_version_num')::int = ${RELEASE_PROOF_POSTGRES_VERSION}
      AND pg_catalog.current_setting('session_replication_role') = 'origin'
      AND pg_catalog.current_setting('transaction_read_only') = CASE WHEN ${reader} THEN 'on' ELSE 'off' END
      AND NOT pg_catalog.pg_is_in_recovery()
      AND (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) = ${target.systemIdentifier}
      AND (SELECT timeline_id FROM pg_catalog.pg_control_checkpoint()) = ${target.timeline}
      AND a.client_addr IS NOT NULL AND s.ssl IS TRUE AS allowed
    FROM pg_catalog.pg_stat_activity a JOIN pg_catalog.pg_stat_ssl s USING (pid)
    JOIN pg_catalog.pg_roles r ON r.rolname = current_user
    JOIN pg_catalog.pg_database d ON d.datname = pg_catalog.current_database()
    WHERE a.pid = pg_catalog.pg_backend_pid() AND d.datname = ${target.database}
      AND d.oid::text = ${target.databaseOid}`;
  if (
    !state?.allowed ||
    !state.backendStart ||
    (previous && (state.pid !== previous.pid || state.backendStart !== previous.backendStart))
  )
    refuse('SESSION_REFUSED');
  return { pid: state.pid, backendStart: state.backendStart };
}

export async function assignResetXid(sql: Session) {
  const [row] = await sql<{ xid8: string }[]>`SELECT pg_catalog.pg_current_xact_id()::text AS xid8`;
  if (!row || !/^[1-9][0-9]{0,19}$/u.test(row.xid8) || BigInt(row.xid8) < 3n)
    refuse('SESSION_REFUSED');
  return row.xid8;
}
