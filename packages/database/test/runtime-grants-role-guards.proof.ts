import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';
import { runSequentially } from './in-order';
import {
  platformDatabaseDefault,
  untrustedRuntimeDefaults,
} from './p0001-runtime-settings.fixture';
import { quoteIdentifier } from './rls-test-connection';
import { provision, runtime } from './runtime-grants-fixture';

class RollbackProbe extends Error {}

async function assertProvisionRefuses(
  admin: postgres.Sql,
  owner: string,
  setup: (tx: postgres.TransactionSql) => Promise<unknown>,
  reason: RegExp,
  target = runtime
) {
  await assert.rejects(
    admin.begin(async tx => {
      await setup(tx);
      await tx`set local role ${tx(owner)}`;
      await assert.rejects(
        tx.savepoint(sp => provision(sp, target)),
        reason
      );
      throw new RollbackProbe();
    }),
    RollbackProbe
  );
}

export async function proveRoleGuards(
  t: TestContext,
  admin: postgres.Sql,
  sql: postgres.Sql,
  database: string
) {
  const [{ owner }] = await sql<{ owner: string }[]>`select current_user as owner`;
  const unsafeFlags = ['SUPERUSER', 'BYPASSRLS', 'CREATEROLE', 'CREATEDB', 'REPLICATION'];
  await runSequentially(unsafeFlags, flag =>
    t.test(`refuses a runtime target with ${flag}`, () =>
      assertProvisionRefuses(
        admin,
        owner,
        tx => tx.unsafe(`alter role ${quoteIdentifier(runtime)} ${flag}`),
        /unsafe role attributes/u
      )
    )
  );
  await assert.rejects(provision(sql, 'invalid_runtime_name'), /Invalid runtime grant target/u);
  const unsafeSetups = [
    ['ownership', `create schema b1_owned authorization ${runtime}`, /owns an object/u],
    ['membership', `grant pg_read_all_data to ${runtime}`, /unsafe role membership/u],
    [
      'a role able to inherit the target',
      `create role b1_other; grant ${runtime} to b1_other with inherit true, set false`,
      /unsafe role membership/u,
    ],
    [
      'a role able to set the target',
      `create role b1_other; grant ${runtime} to b1_other with inherit false, set true`,
      /unsafe role membership/u,
    ],
    ['CREATE on public', 'grant create on schema public to public', /can create objects/u],
    [
      'CREATE on the database',
      `grant create on database ${quoteIdentifier(database)} to public`,
      /can create objects/u,
    ],
    [
      'a creator default for the target',
      `alter default privileges for role ${quoteIdentifier(owner)} in schema public grant select on tables to ${runtime}`,
      /Creator defaults/u,
    ],
    [
      'an executable definer',
      'create schema b1_definer; create function b1_definer.read() returns integer language sql security definer as $$ select 1 $$',
      /bypass row security/u,
    ],
    [
      'a writable replication mode',
      `grant set on parameter session_replication_role to ${runtime}`,
      /can change session_replication_role/u,
    ],
    [
      'a disabled lock guard',
      'alter table legal_entities disable trigger wp15_legal_entities_runtime_id_guard',
      /row-lock guard rejected/u,
    ],
    [
      'a lock guard owned by another role',
      'alter function public.sponsor_reject_update_fn() owner to current_user',
      /Runtime row-lock guard function rejected: public\.sponsor_reject_update_fn\(\)$/u,
    ],
    [
      'a schema grant option',
      `grant usage on schema public to ${runtime} with grant option`,
      /Grant option on public schema/u,
    ],
    [
      'execution grant option',
      `grant execute on function public.membership_try_insert_individual_sale(jsonb) to ${runtime} with grant option`,
      /Sale routine must not grant execution with grant option/u,
    ],
    [
      'a tenant setting',
      `alter role ${runtime} set app.current_tenant_id = 'b1_forbidden'`,
      /Unsafe database or runtime role settings/u,
    ],
    [
      'a different timeout',
      `alter role ${runtime} set lock_timeout = '4s'`,
      /Unsafe database or runtime role settings/u,
    ],
    [
      'a database-wide tenant setting',
      `alter database ${quoteIdentifier(database)} set app.current_actor_role = 'admin'`,
      /Unsafe database or runtime role settings/u,
    ],
    [
      'a runtime setting in the current database',
      `alter role ${runtime} in database ${quoteIdentifier(database)} set session_replication_role = replica`,
      /Unsafe database or runtime role settings/u,
    ],
    [
      'an all-roles, all-databases tenant default',
      "alter role all set app.current_tenant_id = 'b1_forbidden'",
      /Unsafe database or runtime role settings/u,
    ],
  ] as const;
  await runSequentially(unsafeSetups, ([label, setup, reason]) =>
    t.test(`refuses ${label}`, () =>
      assertProvisionRefuses(admin, owner, tx => tx.unsafe(setup), reason)
    )
  );
  await t.test('allows only the database-local platform default with unchanged ACLs', async () => {
    await assert.rejects(
      admin.begin(async tx => {
        await tx.unsafe(platformDatabaseDefault(database));
        const before = await tx`select proacl::text from pg_proc
          where oid = 'public.interdomestik_apply_runtime_grants(name)'::regprocedure`;
        await tx`set local role ${tx(owner)}`;
        await provision(tx);
        const after = await tx`select proacl::text from pg_proc
          where oid = 'public.interdomestik_apply_runtime_grants(name)'::regprocedure`;
        assert.deepEqual(after, before);
        throw new RollbackProbe();
      }),
      RollbackProbe
    );
  });
  await runSequentially(untrustedRuntimeDefaults(runtime, database), ({ name, setup, message }) =>
    t.test(`refuses ${name}`, () =>
      assertProvisionRefuses(admin, owner, tx => tx.unsafe(setup), message)
    )
  );
  const grants = [
    ['schema', 'usage on schema public'],
    ['relation', 'select on public.claim'],
  ];
  await runSequentially(grants, ([grant, statement]) =>
    t.test(`refuses a second grantor on a ${grant}`, () =>
      assertProvisionRefuses(
        admin,
        owner,
        tx =>
          tx.unsafe(`
        create role b1_other;
        grant ${statement} to b1_other with grant option;
        set local role b1_other;
        grant ${statement} to ${runtime};
        reset role;
      `),
        /Unexpected runtime ACL grantor/u
      )
    )
  );
  const [{ version }] = await sql<{ version: number }[]>`
    select current_setting('server_version_num')::int as version`;
  if (version >= 170000) {
    await t.test('refuses PG17 MAINTAIN from PUBLIC', () =>
      assertProvisionRefuses(
        admin,
        owner,
        tx => tx`grant maintain on public.claim to public`,
        /Unexpected effective runtime MAINTAIN/u
      )
    );
  }
  await t.test('only the migration owner may apply the list', async () => {
    const target = `interdomestik_e2e_runtime_${randomBytes(6).toString('hex')}`;
    await assert.rejects(
      admin.begin(async tx => {
        // A superuser-created target has no creator edge tied to the migration owner.
        await tx`create role ${tx(target)} nologin`;
        await tx`create role b1_not_owner`;
        await tx`grant execute on function public.interdomestik_apply_runtime_grants(name) to b1_not_owner`;
        await tx`set local role b1_not_owner`;
        await assert.rejects(
          tx.savepoint(sp => provision(sp, target)),
          {
            code: 'P0001',
            message: 'Runtime grants must be applied by the migration owner',
          }
        );
        throw new RollbackProbe();
      }),
      RollbackProbe
    );
  });
}
