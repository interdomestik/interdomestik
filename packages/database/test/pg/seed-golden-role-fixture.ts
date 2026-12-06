import assert from 'node:assert/strict';
import type { DisposableClient } from '../../src/disposable-client';
import { RELEASE_PROOF_POSTGRES_VERSION } from '../../src/release-postgres-version';
import {
  assertGoldenServiceActive,
  assertOwnedGoldenDatabase,
  type GoldenService,
} from './seed-golden-service';
import type { GoldenRole, GoldenRoleFixture } from './seed-golden-suite-lifecycle';

type Client = Pick<DisposableClient, 'unsafe'>;
const lockName = 'interdomestik:golden-seed-api-roles';

export function goldenRoleFixture(
  admin: DisposableClient,
  service: GoldenService
): GoldenRoleFixture {
  let lockPid: number | undefined;
  const assertSession = async (client: Client) => {
    assertGoldenServiceActive(service, service.databaseUrl);
    const [row] = await client.unsafe<{ pid: number; marker: string }[]>(
      "select pg_backend_pid()::int as pid, current_setting('interdomestik.golden_fixture_marker',true) as marker"
    );
    assert.equal(row.pid, lockPid, 'golden fixture uses the session holding its advisory lock');
    assert.ok(row.marker === service.marker, 'golden session belongs to the owned service');
  };
  const read = async (client: Client = admin) => {
    await assertSession(client);
    const roles = await client.unsafe<GoldenRole[]>(`
      select oid::text as oid, rolname::text as name, rolcanlogin as login, rolsuper as superuser,
        rolbypassrls as bypass, rolcreatedb as "createDb", rolcreaterole as "createRole",
        rolreplication as replication, rolinherit as "inherit",
        (select count(*)::int from pg_catalog.pg_auth_members m where m.roleid=r.oid or m.member=r.oid) as memberships
      from pg_catalog.pg_roles r where rolname in ('anon','authenticated','service_role') order by rolname
    `);
    return [...roles];
  };
  return {
    async checkVersion() {
      await assertOwnedGoldenDatabase(service, service.databaseUrl);
      const [{ version, marker }] = await admin`
        select current_setting('server_version_num')::int as version,
          current_setting('interdomestik.golden_fixture_marker',true) as marker`;
      assert.equal(version, RELEASE_PROOF_POSTGRES_VERSION, 'golden fixture requires PG17.12');
      assert.ok(marker === service.marker, 'actual golden database has its owned marker');
    },
    async lock() {
      const [{ acquired, pid }] = await admin`select pg_backend_pid()::int as pid,
        pg_try_advisory_lock(hashtextextended(${lockName},0)) as acquired`;
      lockPid = pid;
      return acquired;
    },
    async unlock() {
      await assertSession(admin);
      const [{ released }] =
        await admin`select pg_advisory_unlock(hashtextextended(${lockName},0)) as released`;
      assert.equal(released, true, 'golden fixture retained its advisory lock');
    },
    read,
    async create(capture) {
      await assertOwnedGoldenDatabase(service, service.databaseUrl);
      return admin.begin(async sql => {
        await assertSession(sql);
        await sql`create role anon nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication inherit`;
        await sql`create role authenticated nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication inherit`;
        await sql`create role service_role nologin nosuperuser bypassrls nocreatedb nocreaterole noreplication inherit`;
        // A failed first read, PID check or posture validation rolls the DDL back too.
        return capture(await read(sql));
      });
    },
    async drop() {
      await assertOwnedGoldenDatabase(service, service.databaseUrl);
      await assertSession(admin);
      await admin`drop role anon, authenticated, service_role`;
    },
  };
}

/** Runs on the owned real service before the positive suite, with the same transaction code. */
export async function proveGoldenCaptureRollback(fixture: GoldenRoleFixture) {
  const fault = new Error('GOLDEN_POST_DDL_CAPTURE_PROBE');
  await assert.rejects(
    fixture.create(() => {
      throw fault;
    }),
    error => error === fault
  );
  assert.deepEqual(await fixture.read(), [], 'failed post-DDL capture left no API role survivor');
}
