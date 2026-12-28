import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { withDisposableClient } from '../src/disposable-client';
import { withDomainPools } from './claim-correspondence-domain.fixture';
import { scratchServerMissing } from './pg/scratch-database';
import {
  credential,
  provePushVersionFence,
  provision,
  readRuntimeAcl,
  runtime,
  seedGoldenRuntimeRows,
  withMigrationOwner,
} from './runtime-grants-fixture';
import { quoteIdentifier, quoteSqlLiteral } from './rls-test-connection';
import {
  type RuntimeAcl,
  assertCurrentRuntimeAcl,
  assertFenceOwner,
  dormantMembershipRelations,
} from './runtime-grants.manifest';
import { sortColumnAcls } from './runtime-grants-privacy-acl.fixture';
import {
  provePushTenantOperations,
  proveRuntimeLockGuards,
  seedRuntimeGrantGuards,
} from './runtime-grants-restricted.proof';
import { proveCaseGrantScope, proveLegalActorScope } from './runtime-grants-actor-scope.proof';
import { proveRegisterAuditRow } from './runtime-grants-register-audit.proof';
import { proveRoleGuards } from './runtime-grants-role-guards.proof';
import { proveAuthenticatedRuntimeEntries } from './runtime-grants-auth.proof';
import { proveRuntimeIndividualSale } from './runtime-grants-sale.proof';
import { proveServiceLevelReport } from './runtime-grants-service-level-report.proof';

const effectiveOnly = ({ relations, routines }: RuntimeAcl) => ({
  relations: relations.map(({ relation, effectiveTable, columns }) => ({
    relation,
    effectiveTable,
    columns: columns.map(({ name, effective }) => ({ name, effective })),
  })),
  routines: routines.map(({ routine, effectiveExecute, effectiveGrantOption }) => ({
    routine,
    effectiveExecute,
    effectiveGrantOption,
  })),
});

test('column ACL comparison ignores entry order and detects grant changes', () => {
  const report = (acl: string) => sortColumnAcls({ columns: [{ name: 'id', acl, effective: [] }] });
  const owner = 'privacy_owner=r/migration_owner';
  const runtime = 'runtime=w/migration_owner';
  const lookup = String.raw`"\"privacy,lookup\"=r/migration_owner"`;
  const expected = report(`{${owner},${runtime},${lookup}}`);

  assert.deepEqual(report(`{${lookup},${owner},${runtime}}`), expected);
  assert.notDeepEqual(report(`{${owner},runtime=rw/migration_owner,${lookup}}`), expected);
  assert.notDeepEqual(report(`{${owner},${runtime}}`), expected);
  assert.notDeepEqual(report(`{${owner},${runtime},${lookup},extra=r/migration_owner}`), expected);
  assert.notDeepEqual(report(`{${owner},runtime=w/other_owner,${lookup}}`), expected);
});

test('direct provisioning refuses drift before granting to a late role', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withMigrationOwner('late-unprovisioned', async (sql, _admin, url, password) => {
    const readGrants = () => sql`
      select exists (select from pg_namespace n cross join lateral aclexplode(n.nspacl) a
          where n.nspname = 'public' and a.grantee = ${runtime}::regrole) as schema_grant,
        has_function_privilege(${runtime}, 'public.membership_try_insert_individual_sale(jsonb)', 'EXECUTE') as sale,
        has_table_privilege(${runtime}, 'public.claim', 'SELECT') as claim,
        has_table_privilege(${runtime}, 'public.agent_clients', 'SELECT') as agent_clients`;
    const before = await readGrants();
    assert.deepEqual(
      [{ ...before[0] }],
      [{ schema_grant: false, sale: false, claim: false, agent_clients: false }]
    );
    const aclBeforeDrift = await readRuntimeAcl(sql);
    for (const guard of ['sponsor_reject_update_fn', 'exchange_rate_reject_mutation_fn']) {
      await t.test(`refuses drift in ${guard} without committing any runtime grants`, async () => {
        await assert.rejects(
          sql.begin(async tx => {
            await tx`create or replace function public.${tx(guard)}()
              returns trigger language plpgsql security invoker
              set search_path = pg_catalog, public as $$ begin return null; end; $$`;
            await provision(tx);
          }),
          new RegExp(`Runtime row-lock guard function rejected: public\\.${guard}\\(\\)$`, 'u')
        );
        assert.deepEqual(await readRuntimeAcl(sql), aclBeforeDrift);
      });
    }
    for (const [label, drift, reason] of [
      [
        'a SECURITY DEFINER sale routine',
        'alter function public.membership_try_insert_individual_sale(jsonb) security definer',
        /SECURITY INVOKER: (?:public\.)?membership_try_insert_individual_sale\(jsonb\)/u,
      ],
      [
        'disabled RLS on claim',
        'alter table public.claim disable row level security',
        /Runtime relation RLS posture rejected on public\.claim$/u,
      ],
      [
        'disabled FORCE RLS on legal_acceptances',
        'alter table public.legal_acceptances no force row level security',
        /Runtime relation RLS posture rejected on public\.legal_acceptances$/u,
      ],
    ] as const) {
      await t.test(`refuses ${label} and rolls back the grant transaction`, async () => {
        await assert.rejects(
          sql.begin(async tx => {
            await tx.unsafe(drift);
            await provision(tx);
          }),
          reason
        );
        assert.deepEqual([...(await readGrants())], [...before]);
      });
    }
    await sql`create schema b1_external`;
    await sql`create table b1_external.tenant_rows (id integer)`;
    await sql`grant usage on schema b1_external to ${sql(runtime)}`;
    const aclBefore = await readRuntimeAcl(sql);
    for (const privilege of ['SELECT (id)', 'INSERT']) {
      await t.test(
        `refuses pre-existing ${privilege} outside public without committing grants`,
        async () => {
          await sql.unsafe(`grant ${privilege} on b1_external.tenant_rows to ${runtime}`);
          await assert.rejects(
            provision(sql),
            /Runtime grant target can bypass row security on: b1_external\.tenant_rows$/u
          );
          assert.deepEqual(await readRuntimeAcl(sql), aclBefore);
          assert.deepEqual([...(await readGrants())], [...before]);
          await sql.unsafe(`revoke ${privilege} on b1_external.tenant_rows from ${runtime}`);
        }
      );
    }

    await t.test('admits the enrolled marker and journal ledger reads', async () => {
      await sql.begin(async tx => {
        await tx`create schema runtime_attestation`;
        await tx`create table runtime_attestation.backend_marker (
          marker text primary key check (marker = 'b1-marker'))`;
        await tx`insert into runtime_attestation.backend_marker values ('b1-marker')`;
        await tx`grant usage on schema runtime_attestation, drizzle to ${tx(runtime)}`;
        await tx`grant select on runtime_attestation.backend_marker, drizzle.__drizzle_migrations
          to ${tx(runtime)}`;
        await provision(tx);
      });
      assertCurrentRuntimeAcl(await readRuntimeAcl(sql), runtime, dormantMembershipRelations);
      await withDisposableClient(
        credential(url, runtime, password),
        { applicationName: 'runtime_grants_attestation_reader' },
        async login => {
          const [{ marker }] = await login`select marker from runtime_attestation.backend_marker`;
          assert.equal(marker, 'b1-marker');
          const [entry] = await login`select hash from drizzle.__drizzle_migrations limit 1`;
          assert.ok(entry?.hash);
        }
      );
    });
  });
});

test('the integrated role-present and role-after journal converge with stock public ownership', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  const present = await withMigrationOwner('present', async sql => {
    await t.test('0128 restricts fence reads to its owner', () => assertFenceOwner(sql));
    const acl = await readRuntimeAcl(sql);
    assertCurrentRuntimeAcl(acl, runtime, dormantMembershipRelations);
    return effectiveOnly(acl);
  });
  await withMigrationOwner('late', async (sql, admin, url, password) => {
    const acl = await readRuntimeAcl(sql);
    assertCurrentRuntimeAcl(acl, runtime, dormantMembershipRelations);
    assert.deepEqual(effectiveOnly(acl), present);
    await sql.unsafe(`
      alter role ${runtime} set statement_timeout = '15s';
      alter role ${runtime} set lock_timeout = '5s';
      alter role ${runtime} set idle_in_transaction_session_timeout = '15s';
    `);
    await provision(sql);
    assertCurrentRuntimeAcl(await readRuntimeAcl(sql), runtime, dormantMembershipRelations);
    await withDisposableClient(
      credential(url, runtime, password),
      { applicationName: 'runtime_grants_fresh_login' },
      async restricted => {
        assert.deepEqual(
          [
            ...(await restricted`select session_user as session, current_user as role,
        current_setting('session_replication_role') as replication,
        concat(current_setting('app.current_tenant_id', true), current_setting('app.current_access_tenant_id', true),
          current_setting('app.user_role', true), current_setting('app.current_actor_id', true),
          current_setting('app.current_actor_role', true), current_setting('app.current_actor_branch_id', true)) as scope`),
          ],
          [{ session: runtime, role: runtime, replication: 'origin', scope: '' }]
        );
        for (const statement of [
          'truncate public.claim',
          'delete from public.claim where false',
          'delete from public.branches where false',
          'update public.claim set id = id where false',
          'update public.claim set tenant_id = tenant_id where false',
          'update public.subscriptions set user_id = user_id where false',
          'select billing_contact_email from public.sponsors',
          `select public.interdomestik_apply_runtime_grants('${runtime}')`,
        ])
          await assert.rejects(restricted.unsafe(statement), { code: '42501' }, statement);
        await sql`alter table public.claim add column future_b1_probe text`;
        await assert.rejects(
          restricted`update public.claim set future_b1_probe = null where false`,
          { code: '42501' }
        );
        await sql`alter table public.claim drop column future_b1_probe`;
      }
    );
    await proveRoleGuards(t, admin, sql, url.pathname.slice(1));
  });
});

test('post-0105 legacy grants converge and a replacement provides forward recovery', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('legacy', async (sql, admin, url, password) => {
    const acl = await readRuntimeAcl(sql);
    assertCurrentRuntimeAcl(acl, runtime, dormantMembershipRelations);
    const before = effectiveOnly(acl);
    await withDisposableClient(
      credential(url, runtime, password),
      { applicationName: 'runtime_grants_compatible_writer' },
      restricted => provePushVersionFence(admin, restricted, 'after')
    );

    const [{ definition: replacement }] = await sql<{ definition: string }[]>`
      select pg_catalog.pg_get_functiondef(
        'public.interdomestik_apply_runtime_grants(name)'::regprocedure
      ) as definition
    `;
    assert.ok(replacement);
    const modified = replacement.replace(
      'GRANT SELECT ON public.referrals TO %I',
      'GRANT SELECT (id) ON public.referrals TO %I'
    );
    assert.notEqual(modified, replacement);
    await sql.begin(async tx => {
      await tx.unsafe(modified);
      await provision(tx);
    });
    const report = await readRuntimeAcl(sql);
    const referrals = report.relations.find(relation => relation.relation === 'referrals');
    assert.deepEqual(referrals?.effectiveTable, []);
    assert.deepEqual(
      referrals.columns.filter(col => col.effective.includes('SELECT')).map(col => col.name),
      ['id']
    );
    const after = effectiveOnly(report);
    assert.deepEqual(
      after.relations.filter(row => row.relation !== 'referrals'),
      before.relations.filter(row => row.relation !== 'referrals')
    );
    assert.deepEqual(after.routines, before.routines);
  });
});

test('fresh runtime and E2E logins exercise the guarded locks and tenant scopes', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('late', async (owner, admin, url, password) => {
    const fixtures = await seedRuntimeGrantGuards(admin);
    await withDisposableClient(
      credential(url, runtime, password),
      { applicationName: 'runtime_grants_scopes' },
      async login => {
        await proveRuntimeLockGuards(login, runtime, fixtures);
        await provePushTenantOperations(admin, login);
        await proveCaseGrantScope(admin, login);
        await proveRegisterAuditRow(admin, login);
        await proveLegalActorScope(owner, admin, login);
        // The application modules cache their clients. All three proofs use
        // this same login until the one terminal reset.
        await withDomainPools(admin, login, async () => {
          await t.test(
            'WP-11 reports response times by kind only for the session tenant',
            subtest => proveServiceLevelReport(subtest, admin, login)
          );
          await proveRuntimeIndividualSale(admin);
          await seedGoldenRuntimeRows(admin);
          await proveAuthenticatedRuntimeEntries(owner, admin);
        });
      }
    );

    const role = `interdomestik_e2e_runtime_${randomBytes(6).toString('hex')}`;
    const e2ePassword = randomBytes(24).toString('hex');
    await owner.unsafe(
      `create role ${quoteIdentifier(role)} login noinherit password ${quoteSqlLiteral(e2ePassword)}`
    );
    try {
      await provision(owner, role);
      await withDisposableClient(
        credential(url, role, e2ePassword),
        { applicationName: 'runtime_grants_e2e_scopes' },
        login => proveRuntimeLockGuards(login, role, fixtures)
      );
    } finally {
      await admin`drop owned by ${admin(role)}`;
      await admin`drop role ${admin(role)}`;
    }
  });
});
