import type postgres from 'postgres';

type Session = postgres.ReservedSql<Record<never, never>>;
type Snapshot = {
  catalog: string;
  platform: string;
  emptyManaged: boolean;
  isolated: boolean;
  roots: number;
};

type ResetFixtureSeal = Readonly<Pick<Snapshot, 'catalog' | 'platform'>>;
type ResetStatus =
  | 'RESET_VERIFIED'
  | 'RESET_CATALOG_DRIFT'
  | 'RESET_LOCK_REFUSED'
  | 'RESET_EXECUTION_ROLLED_BACK'
  | 'RESET_RECONCILE_REQUIRED';

export async function requireDisposableSession(sql: Session) {
  const [state] = await sql<{ allowed: boolean; pid: number }[]>`
    SELECT current_setting('server_version_num') = '170012'
      AND current_database() ~ '^interdomestik_admin_config_pg17_[0-9a-f]{12}$'
      AND current_user = 'postgres' AND session_user = current_user
      AND NOT coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()),true)
      AND (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname=current_user) AS allowed,
      pg_backend_pid()::int AS pid`;
  if (state?.allowed !== true) throw new Error('RESET_DISPOSABLE_SESSION_REFUSED');
  return state.pid;
}

export async function captureResetFixture(sql: Session): Promise<Snapshot> {
  const [snapshot] = await sql<Snapshot[]>`
    SELECT
      encode(sha256(convert_to((SELECT coalesce(jsonb_agg(
        to_jsonb(c) || jsonb_build_object('columns',(
          SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attnum)
          FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid
        )) ORDER BY n.nspname,c.relname
      ),'[]'::jsonb) FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('public','drizzle'))::text,'UTF8')),'hex') AS catalog,
      encode(sha256(convert_to(jsonb_build_object(
        'auth',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.relname) FROM pg_catalog.pg_class c
          WHERE c.relnamespace='auth'::regnamespace),
        'storage',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.relname) FROM pg_catalog.pg_class c
          WHERE c.relnamespace='storage'::regnamespace),
        'extensions',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.extname) FROM pg_catalog.pg_extension e),
        'public_acl',(SELECT nspacl FROM pg_catalog.pg_namespace WHERE nspname='public')
      )::text,'UTF8')),'hex') AS platform,
      (SELECT count(*) = 2 FROM pg_catalog.pg_class
        WHERE oid IN ('auth.users'::regclass,'storage.objects'::regclass) AND relkind = 'r')
        AND NOT pg_catalog.row_security_active('auth.users')
        AND NOT pg_catalog.row_security_active('storage.objects')
        AND NOT EXISTS (SELECT 1 FROM auth.users)
        AND NOT EXISTS (SELECT 1 FROM storage.objects) AS "emptyManaged",
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity
        WHERE pid <> pg_backend_pid() AND datname = current_database()
          AND backend_type = 'client backend') AS isolated,
      (SELECT count(*)::int FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname IN ('public','drizzle') AND c.relkind IN ('r','p','v','m','S','f'))
        AS roots`;
  if (!snapshot) throw new Error('RESET_FIXTURE_SNAPSHOT_REFUSED');
  return snapshot;
}

function eligible(snapshot: Snapshot, seal: ResetFixtureSeal) {
  return (
    snapshot.catalog === seal.catalog &&
    snapshot.platform === seal.platform &&
    snapshot.emptyManaged &&
    snapshot.isolated &&
    snapshot.roots === 3
  );
}

async function rollback(sql: Session, status: ResetStatus): Promise<ResetStatus> {
  try {
    await sql`ROLLBACK`;
    return status;
  } catch {
    return 'RESET_RECONCILE_REQUIRED';
  }
}

/** Fixed disposable-fixture DDL only. The protected staging workflow has no connection path. */
export async function runResetOnDisposableSession(
  sql: Session,
  seal: ResetFixtureSeal,
  injectFailure = false
): Promise<ResetStatus> {
  const pid = await requireDisposableSession(sql);
  try {
    await sql`BEGIN`;
    await sql`SET LOCAL search_path = pg_catalog`;
    await sql`SET LOCAL lock_timeout = '1s'`;
    await sql`SET LOCAL statement_timeout = '5s'`;
    const [lock] = await sql<{ acquired: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(673167055, -773281837) AS acquired`;
    if (lock?.acquired !== true) return rollback(sql, 'RESET_LOCK_REFUSED');
    if (!eligible(await captureResetFixture(sql), seal)) {
      return rollback(sql, 'RESET_CATALOG_DRIFT');
    }
    await sql`LOCK TABLE public.reset_accounts, public.reset_payments,
      drizzle.reset_journal, auth.users, storage.objects IN ACCESS EXCLUSIVE MODE`;
    if (!eligible(await captureResetFixture(sql), seal)) {
      return rollback(sql, 'RESET_CATALOG_DRIFT');
    }
    await sql`DROP TABLE public.reset_accounts, public.reset_payments RESTRICT`;
    if (injectFailure) await sql`SELECT 1 / 0`;
    await sql`DROP TABLE drizzle.reset_journal RESTRICT`;
    await sql`DROP SCHEMA drizzle RESTRICT`;
    const after = await captureResetFixture(sql);
    if (
      after.platform !== seal.platform ||
      !after.emptyManaged ||
      !after.isolated ||
      after.roots !== 0 ||
      (await requireDisposableSession(sql)) !== pid
    ) {
      return rollback(sql, 'RESET_EXECUTION_ROLLED_BACK');
    }
  } catch {
    return rollback(sql, 'RESET_EXECUTION_ROLLED_BACK');
  }
  try {
    await sql`COMMIT`;
    const after = await captureResetFixture(sql);
    return after.platform === seal.platform && after.emptyManaged && after.roots === 0
      ? 'RESET_VERIFIED'
      : 'RESET_RECONCILE_REQUIRED';
  } catch {
    return 'RESET_RECONCILE_REQUIRED';
  }
}
