#!/usr/bin/env node
// Provisions the restricted LOGIN runtime role the E2E web server connects as (Plan070 U2-a): only
// the app's DATABASE_URL_RLS uses it, so tenant-scoped gate queries run under real RLS. Its password
// is derived from the admin credential and cluster, so every admin-capable process agrees on it.
import { findRowSecurityBypasses, grantE2eRuntimePrivileges } from './e2e-runtime-role-grants.mjs';
import {
  E2E_RUNTIME_ROLE,
  resolveE2eRuntimeUrl,
  RuntimeRoleError,
} from '../apps/web/src/lib/e2e-runtime-url.mjs';

export {
  assertE2eRuntimeTarget,
  E2E_RUNTIME_ROLE,
  resolveE2eRuntimeUrl,
  RuntimeRoleError,
} from '../apps/web/src/lib/e2e-runtime-url.mjs';

// Stable signed 64-bit key serializing role DDL across concurrent lanes on one database.
const ROLE_DDL_LOCK_KEY = 930802;
const ROLE_FLAGS = 'LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION';
// PG <16 lets only superusers name SUPERUSER/BYPASSRLS/REPLICATION in ALTER ROLE (Supabase's admin
// is not one); an existing role keeps them and assertRoleState fails closed if any is set.
const ALTER_ROLE_FLAGS = 'LOGIN NOINHERIT NOCREATEDB NOCREATEROLE';

// R-13: every client comes from the guarded factory (loopback or the confirmed CI container, judged
// with this process's PG* environment, before a driver exists); tsx loads it once, on first use.
let factory;
const loadFactory = () =>
  (factory ??= import('tsx/cjs/api').then(api =>
    api.require('../packages/database/src/disposable-client.ts', import.meta.url)
  ));
export const openGuardedClient = async (url, applicationName) =>
  (await loadFactory()).openDisposableClient(url, { applicationName });

async function provisionRole(sql, role, password) {
  await sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(${ROLE_DDL_LOCK_KEY})`;
    const [existing] = await tx`select 1 from pg_roles where rolname = ${role}`;
    const command = existing
      ? `ALTER ROLE ${role} ${ALTER_ROLE_FLAGS}`
      : `CREATE ROLE ${role} ${ROLE_FLAGS}`;
    const [{ literal }] = await tx`select quote_literal(${password}) as literal`;
    await tx.unsafe(`${command} PASSWORD ${literal}`);
    const [{ db }] = await tx`select quote_ident(current_database()) as db`;
    await tx.unsafe(`GRANT CONNECT ON DATABASE ${db} TO ${role}`);
    await tx.unsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await grantE2eRuntimePrivileges(tx, role);
    await assertRolePosture(tx, role);
  });
}

export async function assertRoleState(sql, role) {
  const [state] = await sql`
    select rolsuper, rolbypassrls, rolinherit, rolcreatedb, rolcreaterole, rolreplication,
      rolcanlogin,
      (select count(*)::int from pg_auth_members m where m.member = r.oid) as memberships,
      (select count(*)::int from pg_class c where c.relowner = r.oid) +
        (select count(*)::int from pg_namespace s where s.nspowner = r.oid) +
        (select count(*)::int from pg_proc p where p.proowner = r.oid) +
        (select count(*)::int from pg_database d where d.datdba = r.oid) as owned,
      exists (
        select from pg_db_role_setting s
        cross join lateral unnest(s.setconfig) as entry(setting)
        cross join pg_database d
        where d.datname = current_database()
          and ((s.setrole = r.oid and not (
            s.setdatabase in (0, d.oid) and entry.setting in (
              'statement_timeout=15s', 'lock_timeout=5s', 'idle_in_transaction_session_timeout=15s'
            )
          )) or (s.setrole = 0 and s.setdatabase in (0, d.oid)
            and split_part(entry.setting, '=', 1) ~ '^(session_replication_role$|role$|app[.])'
            and not (s.setdatabase = d.oid
              and split_part(entry.setting, '=', 1) collate pg_catalog."C" = 'app.settings.jwt_exp')))
      ) as "unsafeSettings",
      has_schema_privilege(r.oid, 'public', 'CREATE') as "schemaCreate",
      has_database_privilege(r.oid, current_database(), 'CREATE') as "databaseCreate"
    from pg_roles r where rolname = ${role}`;
  const unsafe =
    !state ||
    state.rolsuper ||
    state.rolbypassrls ||
    state.rolinherit ||
    state.rolcreatedb ||
    state.rolcreaterole ||
    state.rolreplication ||
    !state.rolcanlogin ||
    state.memberships !== 0 ||
    state.owned !== 0 ||
    state.unsafeSettings ||
    state.schemaCreate ||
    state.databaseCreate;
  if (unsafe) throw new RuntimeRoleError(`${role} posture is not restricted`);
}

async function assertRolePosture(sql, role) {
  await assertRoleState(sql, role);
  const bypasses = await findRowSecurityBypasses(sql, role);
  if (bypasses.length > 0) {
    throw new RuntimeRoleError(`${role} can bypass row security on: ${bypasses.join(', ')}`);
  }
}

async function assertRuntimeSession(runtimeUrl, role) {
  const expectedDatabase = new URL(runtimeUrl).pathname.slice(1);
  const sql = await openGuardedClient(runtimeUrl, 'interdomestik_e2e_runtime_probe');
  try {
    // Database- and role-level defaults apply at login, so a preset tenant GUC is caught here.
    const [session] = await sql`
      select session_user as "sessionUser", current_user as "currentUser",
        current_database() as database, rolsuper, rolbypassrls,
        current_setting('session_replication_role') as "replicationRole",
        concat(current_setting('app.current_tenant_id', true),
          current_setting('app.current_access_tenant_id', true),
          current_setting('app.user_role', true), current_setting('app.current_actor_id', true),
          current_setting('app.current_actor_role', true),
          current_setting('app.current_actor_branch_id', true)) as preset
      from pg_roles where rolname = current_user`;
    const restricted =
      session?.sessionUser === role &&
      session.currentUser === role &&
      session.database === expectedDatabase &&
      !session.rolsuper &&
      !session.rolbypassrls &&
      session.replicationRole === 'origin' &&
      session.preset === '';
    if (!restricted)
      throw new RuntimeRoleError('E2E runtime connection is not the restricted role');
  } finally {
    await sql.end({ timeout: 1 });
  }
}

// Advisory locks are per database, so lanes on sibling databases of one cluster can race on
// the cluster-wide role catalog. Retry only those catalog races; every other error is final.
const CATALOG_RACE_CODES = new Set(['42710', '23505', '40001', 'XX000']);
async function provisionRoleWithRetry(sql, role, password, attempt = 1) {
  try {
    return await provisionRole(sql, role, password);
  } catch (error) {
    if (attempt >= 5 || !CATALOG_RACE_CODES.has(error?.code)) throw error;
    await new Promise(resolve => setTimeout(resolve, 200 * attempt));
    return provisionRoleWithRetry(sql, role, password, attempt + 1);
  }
}

/** Creates or re-asserts the restricted role, then proves a fresh login reaches only it. */
export async function provisionE2eRuntimeRole({
  adminUrl,
  runtimeUrl,
  env = process.env,
  role = E2E_RUNTIME_ROLE,
}) {
  // withTenantContext would SET LOCAL ROLE to DB_RLS_ROLE, which this role cannot assume.
  if (env.DB_RLS_ROLE) {
    throw new RuntimeRoleError('DB_RLS_ROLE must be unset for the E2E runtime role');
  }
  const resolved = resolveE2eRuntimeUrl(adminUrl, runtimeUrl, role);
  const password = decodeURIComponent(new URL(resolved).password);
  // The runtime URL is opened only after the role DDL commits: both pass the factory's check first.
  const { assertDisposableUrl } = await loadFactory();
  [adminUrl, resolved].forEach(url => assertDisposableUrl(url));
  const sql = await openGuardedClient(adminUrl, 'interdomestik_e2e_runtime_provision');
  try {
    await provisionRoleWithRetry(sql, role, password);
  } finally {
    await sql.end({ timeout: 1 });
  }
  await assertRuntimeSession(resolved, role);
  return resolved;
}

/** Prints only messages we authored; driver errors are reduced to their SQLSTATE. */
export function describeRuntimeRoleFailure(error) {
  if (error instanceof RuntimeRoleError) return error.message;
  const unsupportedVersion = 'interdomestik_apply_runtime_grants requires PostgreSQL 16 or later';
  if (error?.code === 'P0001' && error.message === unsupportedVersion) return unsupportedVersion;
  const code = typeof error?.code === 'string' && /^[\dA-Z]{5}$/u.test(error.code);
  return `database error ${code ? error.code : 'unknown'}`;
}
