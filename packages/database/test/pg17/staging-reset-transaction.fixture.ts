import type postgres from 'postgres';
import {
  removeResetFixtureRuntime,
  resetFixtureAuthority,
} from './staging-reset-authority.fixture';

type Session = postgres.ReservedSql<Record<never, never>>;
type Snapshot = {
  catalog: string;
  platform: string;
  emptyManaged: boolean;
  isolated: boolean;
  roots: number;
  digest: string | null;
  runtimePresent: boolean;
};

type ResetFixtureSeal = Readonly<Pick<Snapshot, 'catalog' | 'platform' | 'digest'>>;
type ResetStatus =
  | 'RESET_COMMITTED'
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
        ),'triggers',(
          SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid)
          FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid
        ),'constraints',(
          SELECT jsonb_agg(to_jsonb(k) ORDER BY k.oid)
          FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid
        ),'defaults',(
          SELECT jsonb_agg(to_jsonb(d) ORDER BY d.oid)
          FROM pg_catalog.pg_attrdef d WHERE d.adrelid=c.oid
        ),'rules',(
          SELECT jsonb_agg(to_jsonb(r) ORDER BY r.oid)
          FROM pg_catalog.pg_rewrite r WHERE r.ev_class=c.oid
        ),'policies',(
          SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid)
          FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid
        )) ORDER BY n.nspname,c.relname
      ),'[]'::jsonb) FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('public','drizzle'))::text,'UTF8')),'hex') AS catalog,
      encode(sha256(convert_to(jsonb_build_object(
        'auth',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.relname) FROM pg_catalog.pg_class c
          WHERE c.relnamespace='auth'::regnamespace),
        'storage',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.relname) FROM pg_catalog.pg_class c
          WHERE c.relnamespace='storage'::regnamespace),
        'platform_acl',(SELECT jsonb_agg(to_jsonb(n) ORDER BY n.nspname)
          FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('auth','storage','public')),
        'platform_policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid)
          FROM pg_catalog.pg_policy p WHERE p.polrelid IN ('auth.users'::regclass,'storage.objects'::regclass)),
        'extensions',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.extname) FROM pg_catalog.pg_extension e),
        'platform_roles',(SELECT jsonb_agg(to_jsonb(r)-'rolpassword' ORDER BY r.oid)
          FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role'))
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
      ((SELECT count(*) FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname IN ('public','drizzle') AND c.relkind IN ('r','p','v','m','S','f'))
        + (SELECT count(*) FROM pg_catalog.pg_proc
           WHERE pronamespace IN ('public'::regnamespace,to_regnamespace('drizzle')))
        + (SELECT count(*) FROM pg_catalog.pg_type WHERE typrelid=0 AND typelem=0
           AND typnamespace IN ('public'::regnamespace,to_regnamespace('drizzle')))
        + (SELECT count(*) FROM pg_catalog.pg_depend
           WHERE refclassid='pg_namespace'::regclass
             AND refobjid IN ('public'::regnamespace,to_regnamespace('drizzle'))
             AND classid NOT IN ('pg_class'::regclass,'pg_proc'::regclass,'pg_type'::regclass,
               'pg_constraint'::regclass,'pg_attrdef'::regclass,'pg_rewrite'::regclass,
               'pg_policy'::regclass,'pg_trigger'::regclass,'pg_default_acl'::regclass)))::int AS roots`;
  if (!snapshot) throw new Error('RESET_FIXTURE_SNAPSHOT_REFUSED');
  return { ...snapshot, ...(await resetFixtureAuthority(sql)) };
}

function eligible(snapshot: Snapshot, seal: ResetFixtureSeal) {
  return (
    snapshot.catalog === seal.catalog &&
    snapshot.platform === seal.platform &&
    snapshot.runtimePresent &&
    seal.digest !== null &&
    snapshot.digest === seal.digest &&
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

function resetStateVerified(snapshot: Snapshot, seal: ResetFixtureSeal) {
  return (
    snapshot.platform === seal.platform &&
    snapshot.emptyManaged &&
    snapshot.roots === 0 &&
    !snapshot.runtimePresent &&
    snapshot.digest === null
  );
}

export async function verifyResetReadback(
  sql: Session,
  originalPid: number,
  seal: ResetFixtureSeal
) {
  if ((await requireDisposableSession(sql)) === originalPid) return false;
  const [state] = await sql<{ readOnly: boolean }[]>`
    SELECT current_setting('transaction_read_only')='on' AS "readOnly"`;
  if (state?.readOnly !== true) return false;
  return resetStateVerified(await captureResetFixture(sql), seal);
}

/** Fixed disposable-fixture DDL only. The protected staging workflow has no connection path. */
export async function runResetOnDisposableSession(
  sql: Session,
  seal: ResetFixtureSeal,
  injectFailure?: 'before-commit' | 'commit-response'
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
    if (injectFailure === 'before-commit') await sql`SELECT 1 / 0`;
    await sql`DROP TABLE drizzle.reset_journal RESTRICT`;
    await sql`DROP SCHEMA drizzle RESTRICT`;
    await removeResetFixtureRuntime(sql);
    const after = await captureResetFixture(sql);
    if (
      !resetStateVerified(after, seal) ||
      !after.isolated ||
      (await requireDisposableSession(sql)) !== pid
    ) {
      return rollback(sql, 'RESET_EXECUTION_ROLLED_BACK');
    }
  } catch {
    return rollback(sql, 'RESET_EXECUTION_ROLLED_BACK');
  }
  try {
    await sql`COMMIT`;
    if (injectFailure === 'commit-response') throw new Error('RESET_FIXTURE_LOST_RESPONSE');
    return 'RESET_COMMITTED';
  } catch {
    return 'RESET_RECONCILE_REQUIRED';
  }
}
