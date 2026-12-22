import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  withDisposableCleanup,
  withDisposableClient,
  type DisposableClient,
} from '../../../../packages/database/src/disposable-client';
import { runSequentially } from '../../../../packages/database/test/in-order';
import { quoteIdentifier } from '../../../../packages/database/test/rls-test-connection';
import { RUNTIME_LOGIN } from './wp18-runtime-target';

// The managed app's DATABASE_URL: one read-only login per run, limited to what Better Auth and the
// active-tenant and portal-access reads select. It exists in the disposable cluster only.

export const IMPORT_TABLES = [
  'membership_import_assignments',
  'membership_import_lists',
  'membership_import_receipts',
  'membership_import_rows',
  'membership_prior_paid_list_revisions',
  'sponsor_contract_year_seats',
  'sponsor_contract_years',
];
const COLUMN_LIMITS: Readonly<Record<string, readonly string[]>> = {
  tenants: ['id', 'is_active'],
  user_roles: ['role', 'tenant_id', 'user_id'],
};
const READABLE = ['session', 'tenants', 'user', 'user_roles'];

export type IdentityLogin = Readonly<{
  role: string;
  url: string;
  /** Takes the session read away and gives it back, for the outage case. */
  refuseSessions(): Promise<void>;
  restoreSessions(): Promise<void>;
}>;

/** Creates the login after the runtime role, runs `work`, then drops everything it was granted. */
export function withIdentityLogin<T>(
  admin: DisposableClient,
  setupUrl: string,
  work: (login: IdentityLogin) => Promise<T>
): Promise<T> {
  const role = `interdomestik_wp18_identity_${randomBytes(6).toString('hex')}`;
  const password = randomBytes(24).toString('hex');
  const url = new URL(setupUrl);
  url.username = role;
  url.password = password;
  const database = url.pathname.slice(1);
  const name = admin(role);
  return withDisposableCleanup(
    async () => {
      await admin.unsafe(`create role ${quoteIdentifier(role)} login nosuperuser nobypassrls
        noinherit nocreatedb nocreaterole noreplication password '${password}'`);
      await admin`revoke all on database ${admin(database)} from public`;
      await admin`grant connect on database ${admin(database)} to ${name}`;
      await admin`grant usage on schema public to ${name}`;
      await admin`grant select on public.session, public."user" to ${name}`;
      await admin`grant select (id, is_active) on public.tenants to ${name}`;
      await admin`grant select (user_id, tenant_id, role) on public.user_roles to ${name}`;
      await admin`grant execute on function public.member_sign_in_closed(text) to ${name}`;
      await runSequentially(READABLE, async table => {
        await admin`create policy wp18_identity_read on public.${admin(table)}
          for select to ${name} using (true)`;
      });
      return work({
        role,
        url: url.toString(),
        refuseSessions: async () => {
          await admin`revoke select on public.session from ${name}`;
        },
        restoreSessions: async () => {
          await admin`grant select on public.session to ${name}`;
        },
      });
    },
    async () => {
      const [created] = await admin`select 1 from pg_catalog.pg_roles where rolname = ${role}`;
      // Removes its grants and policies here. The cluster cleanup then drops the role itself.
      if (created) await admin`drop owned by ${name}`;
    },
    'The identity login and its cleanup both failed'
  );
}

/** Exactly the approved reads, no write anywhere, no elevated attribute and no membership. */
async function attestGrants(admin: DisposableClient, role: string) {
  const [posture] = await admin`select rolsuper or rolbypassrls or rolinherit or rolcreatedb
      or rolcreaterole or rolreplication as elevated, rolcanlogin as login,
    (select count(*)::int from pg_auth_members m where r.oid in (m.member, m.roleid)) as memberships,
    (select count(*)::int from pg_class c where c.relowner = r.oid) as owned,
    has_schema_privilege(r.oid, 'public', 'CREATE') as creates,
    has_database_privilege(r.oid, current_database(), 'CREATE, TEMPORARY') as extends
    from pg_roles r where rolname = ${role}`;
  assert.deepEqual(
    { ...posture },
    { elevated: false, login: true, memberships: 0, owned: 0, creates: false, extends: false },
    'the identity login is not restricted'
  );
  const relations = await admin<
    { name: string; columns: string[]; total: number; writes: boolean }[]
  >`select c.relname as name, count(*)::int as total,
      coalesce(array_agg(a.attname::text order by a.attname::text)
        filter (where has_column_privilege(${role}, c.oid, a.attnum, 'SELECT')), '{}') as columns,
      has_table_privilege(${role}, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
        or has_any_column_privilege(${role}, c.oid, 'INSERT, UPDATE, REFERENCES') as writes
    from pg_class c join pg_attribute a
      on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relkind in ('r', 'p', 'v', 'm', 'f')
      and c.relnamespace not in ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
      and c.relnamespace::regnamespace::text !~ '^pg_'
    group by c.oid, c.relname order by c.relname`;
  assert.ok(!relations.some(item => item.writes), 'the identity login can write');
  const readable = relations.filter(item => item.columns.length > 0);
  assert.deepEqual(
    readable.map(item => item.name),
    READABLE,
    'the identity login reads another relation'
  );
  for (const { name, columns, total } of readable) {
    const limit = COLUMN_LIMITS[name];
    if (limit) assert.deepEqual(columns, limit, `the identity login reads more of ${name}`);
    else assert.equal(columns.length, total, `Better Auth needs every column of ${name}`);
  }
}

const denied = { code: '42501' };

/** The same facts through a real login: what it reads, and what PostgreSQL refuses. */
export async function attestIdentity(
  admin: DisposableClient,
  login: IdentityLogin,
  maintenanceDatabase: string
) {
  await attestGrants(admin, login.role);
  await withDisposableClient(
    login.url,
    { applicationName: 'wp18_identity_probe' },
    async client => {
      const [who] = await client`select session_user::text as session, current_user::text as role`;
      assert.deepEqual({ ...who }, { session: login.role, role: login.role });
      const [seen] = await client`select (select count(*)::int from public."user") as users,
        (select count(*)::int from public.tenants where is_active) as tenants,
        public.member_sign_in_closed('wp18-no-such-user') as closed`;
      assert.ok(seen.users > 0 && seen.tenants > 0 && seen.closed === false);
      await client`select user_id, tenant_id, role from public.user_roles limit 1`;
      await runSequentially(IMPORT_TABLES, async table => {
        await assert.rejects(client`select 1 from public.${client(table)} limit 1`, denied, table);
      });
      await assert.rejects(client`select tax_id from public.tenants limit 1`, denied);
      await assert.rejects(client`update public.session set "updatedAt" = now()`, denied);
      await assert.rejects(client`delete from public.session`, denied);
      await assert.rejects(client`set role ${client(RUNTIME_LOGIN)}`, denied);
    }
  );
  // No database but the generated one admits the login, the template included.
  await runSequentially([maintenanceDatabase, 'template1'], async database => {
    const other = new URL(login.url);
    other.pathname = `/${database}`;
    await assert.rejects(
      withDisposableClient(
        other.toString(),
        { applicationName: 'wp18_identity_elsewhere' },
        client => client`select 1`
      ),
      denied,
      database
    );
  });
  return { login: login.role, importTables: '42501', otherDatabases: '42501' };
}
