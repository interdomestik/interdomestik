import assert from 'node:assert/strict';
import {
  withDisposableCleanup,
  type DisposableClient,
} from '../../../../packages/database/src/disposable-client';
import { runSequentially } from '../../../../packages/database/test/in-order';
import { quoteIdentifier } from '../../../../packages/database/test/rls-test-connection';

// PostgreSQL logins belong to the whole cluster, not to one database. The managed WP-18 run creates
// some, so it accepts only an exclusively assigned disposable cluster and leaves none behind.
// Pattern: packages/database/test/pg/release-foreign-owner-cluster.fixture.ts.

const otherDatabases = async (admin: DisposableClient) =>
  (
    await admin<{ name: string }[]>`select datname as name from pg_catalog.pg_database
      where not datistemplate and datname <> current_database() order by datname`
  ).map(row => row.name);

const interdomestikRoles = async (admin: DisposableClient) =>
  (
    await admin<{ name: string }[]>`select rolname as name from pg_catalog.pg_roles
      where starts_with(rolname, 'interdomestik') order by rolname`
  ).map(row => row.name);

const publiclyOpen = async (admin: DisposableClient) =>
  (
    await admin<{ name: string }[]>`select d.datname as name from pg_catalog.pg_database d
      cross join lateral pg_catalog.aclexplode(
        coalesce(d.datacl, pg_catalog.acldefault('d', d.datdba))) acl
      where d.datallowconn and acl.grantee = 0 and acl.privilege_type = 'CONNECT'
      order by d.datname`
  ).map(row => row.name);

/**
 * Runs `work` while no database admits PUBLIC, then removes every login and capability role the run
 * created and reads back that they are gone. `admin` is a superuser session that stays open for the
 * whole run and holds its lock. A failed cleanup fails the run, also when `work` succeeded.
 */
export async function withExclusiveCluster<T>(
  admin: DisposableClient,
  work: () => Promise<T>
): Promise<T> {
  const [login] =
    await admin`select rolsuper from pg_catalog.pg_roles where rolname = session_user`;
  assert.equal(login?.rolsuper, true, 'the managed run needs a superuser on its own cluster');
  const [lock] = await admin`select pg_catalog.pg_try_advisory_lock(
    pg_catalog.hashtextextended('interdomestik:wp18-managed-run', 0)) as acquired`;
  assert.equal(lock?.acquired, true, 'another managed run uses this cluster');
  assert.deepEqual(await otherDatabases(admin), [], 'the cluster holds another database');
  assert.deepEqual(await interdomestikRoles(admin), [], 'the cluster holds an interdomestik role');

  const open = await publiclyOpen(admin);
  return withDisposableCleanup(
    async () => {
      await runSequentially(open, async name => {
        await admin`revoke connect on database ${admin(name)} from public`;
      });
      return work();
    },
    async () => {
      // Roles can own objects or hold grants only in the generated database, so it must be gone.
      assert.deepEqual(await otherDatabases(admin), [], 'the generated database was not removed');
      const created = await interdomestikRoles(admin);
      if (created.length > 0)
        await admin.unsafe(`drop role ${created.map(quoteIdentifier).join(', ')}`);
      assert.deepEqual(await interdomestikRoles(admin), [], 'a login outlived the managed run');
      await runSequentially(open, async name => {
        await admin`grant connect on database ${admin(name)} to public`;
      });
    },
    'The managed WP-18 run and its cluster cleanup both failed'
  );
}
