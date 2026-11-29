#!/usr/bin/env node
// Provisions the restricted LOGIN runtime role the E2E web server connects as (Plan070 U2-a): only
// the app's DATABASE_URL_RLS uses it, so tenant-scoped gate queries run under real RLS. Its password
// is derived from the admin credential and cluster, so every admin-capable process agrees on it.
import { createHmac } from 'node:crypto';
import { findRowSecurityBypasses, grantE2eRuntimePrivileges } from './e2e-runtime-role-grants.mjs';

export const E2E_RUNTIME_ROLE = 'interdomestik_e2e_runtime';
// Probe suites pass a suffixed role so their adversarial catalog edits never touch the lane role.
const ROLE_PATTERN = /^interdomestik_e2e_runtime(?:_[a-z\d]{1,24})?$/u;
// Stable signed 64-bit key serializing role DDL across concurrent lanes on one database.
const ROLE_DDL_LOCK_KEY = 930802;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const ROLE_FLAGS = 'LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION';
// PG <16 lets only superusers name SUPERUSER/BYPASSRLS/REPLICATION in ALTER ROLE (Supabase's admin
// is not one); an existing role keeps them and assertRoleState fails closed if any is set.
const ALTER_ROLE_FLAGS = 'LOGIN NOINHERIT NOCREATEDB NOCREATEROLE';

/** Errors whose message is safe to print: they never carry SQL text or credentials. */
export class RuntimeRoleError extends Error {}

function assertDriverAuthority(value, url, label) {
  const authority = value.slice(value.indexOf('://') + 3).split(/[?/]/)[0];
  const parts = authority.split('@');
  const host = parts.at(-1).split(':')[0];
  if (
    /[#\\\s]/u.test(value) ||
    parts.length > 2 ||
    !/^[a-z\d.-]+$/i.test(host) ||
    host.toLowerCase() !== url.hostname.toLowerCase()
  ) {
    throw new RuntimeRoleError(`${label} has an ambiguous database authority`);
  }
}

function parseLoopbackUrl(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new RuntimeRoleError(`${label} is not a valid database URL`);
  }
  if (!/^postgres(?:ql)?:$/u.test(url.protocol)) {
    throw new RuntimeRoleError(`${label} must be postgres`);
  }
  assertDriverAuthority(value, url, label);
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    throw new RuntimeRoleError(`${label} must target a loopback host`);
  }
  if (url.search) throw new RuntimeRoleError(`${label} must not carry connection options`);
  if (!/^\/[a-z][a-z\d_]{0,62}$/u.test(url.pathname)) {
    throw new RuntimeRoleError(`${label} must name a plain database`);
  }
  return url;
}

// The port the driver uses (PGPORT for a portless URL, read as a number): 05432 is 5432.
function effectivePort(url) {
  const port = url.port || process.env.PGPORT || '5432';
  if (/^\d+$/u.test(port) && port > 0 && port < 65536) return port.replace(/^0+/u, '');
  throw new RuntimeRoleError('PGPORT must be a port number');
}
const databaseTarget = url => `loopback:${effectivePort(url)}${url.pathname}`;

function assertRoleName(role) {
  if (!ROLE_PATTERN.test(role)) throw new RuntimeRoleError('unsupported E2E runtime role name');
  return role;
}

/** Fails before any destructive preparation when the admin URL is not a loopback test DB. */
export function assertE2eRuntimeTarget(adminUrl) {
  parseLoopbackUrl(adminUrl, 'E2E admin database URL');
}

/** Returns the runtime URL: the configured override, or the derived per-cluster credential. */
export function resolveE2eRuntimeUrl(adminUrl, configuredRuntimeUrl, role = E2E_RUNTIME_ROLE) {
  assertRoleName(role);
  const admin = parseLoopbackUrl(adminUrl, 'E2E admin database URL');
  if (!configuredRuntimeUrl) {
    const runtime = new URL(admin);
    runtime.username = role;
    runtime.password = createHmac('sha256', decodeURIComponent(admin.password))
      // Roles are cluster-wide and hosts loopback: key on the port, so spellings never rotate it.
      .update(`${role}:v2:loopback:${effectivePort(admin)}`)
      .digest('hex');
    return runtime.toString();
  }
  const runtime = parseLoopbackUrl(configuredRuntimeUrl, 'E2E_SERVER_DATABASE_URL_RLS');
  if (decodeURIComponent(runtime.username) !== role) {
    throw new RuntimeRoleError(`E2E_SERVER_DATABASE_URL_RLS must connect as ${role}`);
  }
  if (!/^[\dA-Za-z_-]{16,}$/u.test(decodeURIComponent(runtime.password))) {
    throw new RuntimeRoleError('E2E_SERVER_DATABASE_URL_RLS needs a hex or base64url password');
  }
  if (databaseTarget(runtime) !== databaseTarget(admin)) {
    throw new RuntimeRoleError('E2E_SERVER_DATABASE_URL_RLS must target the admin URL database');
  }
  return runtime.toString();
}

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
