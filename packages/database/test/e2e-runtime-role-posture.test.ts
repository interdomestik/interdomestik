import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { openDisposableClient, withDisposableClient } from '../src/disposable-client';
import { insertClaim, seedActors } from './claim-correspondence.fixture';
import { migrateJournal } from './pg16/scratch-database';
import { provisionE2eRuntimeRole } from './e2e-runtime-role.fixture';
import { readRuntimeAcl } from './runtime-grants-fixture';

const migrations = fileURLToPath(new URL('../drizzle', import.meta.url));
const required = process.env.REQUIRE_RLS_INTEGRATION === '1';
const suffix = randomBytes(6).toString('hex');
const ROLE = `interdomestik_e2e_runtime_p${suffix}`;
const DATABASE = `e2e_role_probe_${suffix}`;

// Each adversarial state must make provisioning fail closed; `undo` restores the baseline.
// `superuser` states can only be built by a superuser admin (CI postgres:16). An optional run on a
// non-superuser admin (local Supabase) skips them by name; a required run fails instead.
const BYPASSES: {
  name: string;
  prepare?: string;
  setup: string;
  undo: string;
  message: RegExp;
  superuser?: true;
}[] = [
  {
    name: 'a public table without row security',
    setup: 'create table public.open_rows(id int)',
    undo: 'drop table public.open_rows',
    message: /bypass row security on: public\.open_rows/u,
  },
  {
    name: 'a definer-rights view granted to the role',
    setup: `create view public.owner_view as select * from t1; grant select on owner_view to ${ROLE}`,
    undo: 'drop view public.owner_view',
    message: /Runtime grant target can bypass row security/u,
  },
  {
    name: 'a column grant on a definer-rights view to PUBLIC',
    setup:
      'create view public.owner_view as select * from t1; grant select (tenant_id) on owner_view to public',
    undo: 'drop view public.owner_view',
    message: /Runtime grant target can bypass row security/u,
  },
  {
    name: 'a definer-rights view granted only DELETE',
    setup: `create view public.owner_view as select * from t1; grant delete on owner_view to public`,
    undo: 'drop view public.owner_view',
    message: /Unexpected effective runtime (?:DELETE|UPDATE) on public\.owner_view/u,
  },
  {
    name: 'a column UPDATE grant on a definer-rights view',
    setup: `create view public.owner_view as select * from t1; grant update (tenant_id) on owner_view to public`,
    undo: 'drop view public.owner_view',
    message: /Unexpected effective runtime (?:DELETE|UPDATE) on public\.owner_view/u,
  },
  {
    name: 'a definer function in an unusable schema behind an invoker view',
    setup: `create schema hidden;
      create function hidden.peek() returns bigint language sql security definer as $$ select count(*) from public.t1 $$;
      create view public.peek_view with (security_invoker = true) as select hidden.peek();
      grant select on public.peek_view to ${ROLE}`,
    undo: 'drop schema hidden cascade',
    message: /Runtime grant target can bypass row security/u,
  },
  {
    name: 'a table without row security in an unusable schema behind an invoker view',
    setup: `create schema hidden; create table hidden.raw(id int); grant select on hidden.raw to ${ROLE};
      create view public.raw_view with (security_invoker = true) as select * from hidden.raw;
      grant select on public.raw_view to ${ROLE}`,
    undo: 'drop schema hidden cascade',
    message: /bypass row security on: hidden\.raw/u,
  },
  {
    name: 'an extension member outside the reviewed objects',
    setup: 'create extension pg_stat_statements',
    undo: 'drop extension pg_stat_statements',
    message: /Runtime grant target can bypass row security/u,
  },
  {
    name: 'a table without row security added to a reviewed extension',
    // View definitions vary with the PostgreSQL build. Keep the unrelated stats views
    // unreachable so this case specifically exercises the unexpected table.
    setup: `create schema extensions; create extension pg_stat_statements schema extensions;
      revoke select on extensions.pg_stat_statements, extensions.pg_stat_statements_info from public;
      create table public.open_rows(id int);
      alter extension pg_stat_statements add table public.open_rows`,
    undo: 'drop extension pg_stat_statements; drop table if exists public.open_rows; drop schema extensions',
    message: /bypass row security on: .*public\.open_rows/u,
    superuser: true,
  },
  {
    name: 'a SECURITY DEFINER function added to a reviewed extension',
    prepare: `create schema extensions; create extension pg_stat_statements schema extensions;
      revoke select on extensions.pg_stat_statements, extensions.pg_stat_statements_info from public`,
    setup: `create function public.peek() returns bigint language sql security definer as $$ select count(*) from t1 $$;
      alter extension pg_stat_statements add function public.peek()`,
    undo: 'drop extension pg_stat_statements; drop schema extensions',
    message: /Runtime grant target can bypass row security on: public\.peek$/u,
    superuser: true,
  },
  {
    name: 'a materialized view',
    setup: `create materialized view public.snapshot as select * from t1; grant select on snapshot to public`,
    undo: 'drop materialized view public.snapshot',
    message: /Unexpected effective runtime SELECT on public\.snapshot/u,
  },
  {
    name: 'TRUNCATE on a protected table',
    setup: `grant truncate on t1 to public`,
    undo: `revoke truncate on t1 from public`,
    message: /Unexpected effective runtime (?:TRUNCATE|REFERENCES) on public\.t1/u,
  },
  {
    name: 'a column REFERENCES grant',
    setup: `grant references (id) on t1 to public`,
    undo: `revoke references (id) on t1 from public`,
    message: /Unexpected effective runtime (?:TRUNCATE|REFERENCES) on public\.t1/u,
  },
  {
    name: 'an executable SECURITY DEFINER function',
    setup:
      'create function public.peek() returns bigint language sql security definer as $$ select count(*) from t1 $$',
    undo: 'drop function public.peek()',
    message: /Runtime grant target can bypass row security/u,
  },
  {
    name: 'a role membership',
    setup: `grant pg_read_all_data to ${ROLE}`,
    undo: `revoke pg_read_all_data from ${ROLE}`,
    message: /unsafe role membership/u,
  },
  {
    name: 'ownership of a protected table',
    setup: `alter table t1 owner to ${ROLE}`,
    undo: 'alter table t1 owner to current_user',
    message: /owns an object/u,
    superuser: true,
  },
  {
    name: 'BYPASSRLS set on the existing role',
    setup: `alter role ${ROLE} bypassrls`,
    undo: `alter role ${ROLE} nobypassrls`,
    message: /unsafe role attributes/u,
    superuser: true,
  },
  {
    name: 'a role-level tenant GUC',
    setup: `alter role ${ROLE} set app.current_access_tenant_id = 'tenant_b'`,
    undo: `alter role ${ROLE} reset all`,
    message: /Unsafe database or runtime role settings/u,
    superuser: true,
  },
  {
    name: 'a database-level tenant GUC',
    setup: `alter database ${DATABASE} set app.current_access_tenant_id = 'tenant_b'`,
    undo: `alter database ${DATABASE} reset all`,
    message: /Unsafe database or runtime role settings/u,
    superuser: true,
  },
  {
    name: 'CREATE on the public schema',
    setup: `grant create on schema public to ${ROLE}`,
    undo: `revoke create on schema public from ${ROLE}`,
    message: /can create objects/u,
  },
];

test('the E2E runtime role fails closed on every row-security bypass', async t => {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) {
    if (required) assert.fail('DATABASE_URL is required.');
    t.skip('DATABASE_URL is required for the runtime role posture test');
    return;
  }
  const scratchUrl = Object.assign(new URL(adminUrl), { pathname: `/${DATABASE}` }).toString();
  const cluster = openDisposableClient(adminUrl, { applicationName: 'runtime_posture_cluster' });
  await cluster.unsafe(`create database ${DATABASE}`);
  const admin = openDisposableClient(scratchUrl, { applicationName: 'runtime_posture_fixture' });
  const provision = () => provisionE2eRuntimeRole({ adminUrl: scratchUrl, env: {}, role: ROLE });
  try {
    await withDisposableClient(
      scratchUrl,
      { applicationName: 'runtime_posture_journal' },
      async sql => {
        await migrateJournal(sql, migrations);
        await seedActors(sql);
        await insertClaim(sql);
      }
    );
    await admin.unsafe(`
      create table public.t1(id int primary key, tenant_id text not null);
      alter table public.t1 enable row level security;
      create policy p on public.t1
        using (tenant_id = current_setting('app.current_access_tenant_id', true));
      insert into public.t1 values (1, 'tenant_a'), (2, 'tenant_b');`);

    const runtimeUrl = await provision();
    const runtime = openDisposableClient(runtimeUrl, { applicationName: 'runtime_posture_probe' });
    try {
      const [{ count }] = await runtime`select count(*)::int as count from claim`;
      assert.equal(count, 0, 'without a tenant context the role sees no rows');
    } finally {
      await runtime.end({ timeout: 1 });
    }
    assert.equal(await provision(), runtimeUrl, 'reprovisioning keeps the same credential');

    await t.test('accepts the reviewed role timeouts and enrolled reads', async () => {
      await admin.unsafe(`
        alter role ${ROLE} set statement_timeout = '15s';
        alter role ${ROLE} in database ${DATABASE} set lock_timeout = '5s';
        alter role ${ROLE} set idle_in_transaction_session_timeout = '15s';
        create schema runtime_attestation;
        create table runtime_attestation.backend_marker (marker text not null);
        insert into runtime_attestation.backend_marker values ('enrolled');
        grant usage on schema runtime_attestation, drizzle to ${ROLE};
        grant select on runtime_attestation.backend_marker, drizzle.__drizzle_migrations to ${ROLE};
      `);
      assert.equal(await provision(), runtimeUrl);
      await withDisposableClient(
        runtimeUrl,
        { applicationName: 'runtime_enrolled_probe' },
        async sql => {
          const [settings] = await sql`
          select current_setting('statement_timeout') as statement,
            current_setting('lock_timeout') as lock,
            current_setting('idle_in_transaction_session_timeout') as idle`;
          assert.deepEqual({ ...settings }, { statement: '15s', lock: '5s', idle: '15s' });
          const [{ marker }] = await sql`select marker from runtime_attestation.backend_marker`;
          assert.equal(marker, 'enrolled');
          const [entry] = await sql`select hash from drizzle.__drizzle_migrations limit 1`;
          assert.ok(entry?.hash);
        }
      );
      // The adversarial cases below each begin with the default settings.
      await admin.unsafe(`
        alter role ${ROLE} reset all;
        alter role ${ROLE} in database ${DATABASE} reset all;
      `);
    });

    await t.test('wrapper catalog refusal rolls back the grant reconciliation', async () => {
      await admin.unsafe(`
        grant select on public.t1 to ${ROLE};
        create table public.open_rows(id int);
      `);
      try {
        const before = await readRuntimeAcl(admin, ROLE);
        const previousGrant = before.relations.find(({ relation }) => relation === 't1');
        assert.deepEqual(previousGrant?.effectiveTable, ['SELECT']);
        // 0116 removes the stale grant. The wrapper's public-table check then rejects open_rows.
        await assert.rejects(
          provision(),
          new RegExp(`^${ROLE} can bypass row security on: public\\.open_rows$`, 'u')
        );
        assert.deepEqual(await readRuntimeAcl(admin, ROLE), before);
      } finally {
        await admin`drop table public.open_rows`;
      }
      await provision();
      const after = await readRuntimeAcl(admin, ROLE);
      assert.deepEqual(
        after.relations.find(({ relation }) => relation === 't1')?.effectiveTable,
        []
      );
    });

    await t.test('late provisioning preserves the rate verification ACLs', async () => {
      await admin.unsafe(`
        grant insert, update, delete, truncate on public.exchange_rate_verifications,
          public.exchange_rate_verification_limits to ${ROLE};`);
      await provision();
      const rows = await admin`
        select name, has_table_privilege(${ROLE}, name, 'SELECT') as can_read,
          has_table_privilege(${ROLE}, name, 'INSERT') as can_insert,
          has_table_privilege(${ROLE}, name, 'UPDATE, DELETE, TRUNCATE') as can_mutate
        from (values ('public.exchange_rate_verifications'),
          ('public.exchange_rate_verification_limits')) as tables(name)
        order by name`;
      assert.deepEqual(
        rows.map(({ name, can_read, can_insert, can_mutate }) => [
          name,
          can_read,
          can_insert,
          can_mutate,
        ]),
        [
          ['public.exchange_rate_verification_limits', true, false, false],
          ['public.exchange_rate_verifications', true, true, false],
        ]
      );
    });

    const [{ superuser }] = await admin<{ superuser: boolean }[]>`
      select rolsuper as superuser from pg_roles where rolname = current_user`;
    for (const bypass of BYPASSES) {
      const unbuildable = bypass.superuser === true && !superuser;
      const skip = unbuildable && !required && 'building this state needs a superuser admin';
      await t.test(`rejects ${bypass.name}`, { skip }, async () => {
        if (unbuildable) assert.fail('REQUIRE_RLS_INTEGRATION=1 needs a superuser admin here');
        try {
          if (bypass.prepare) {
            await admin.unsafe(bypass.prepare);
            assert.equal(await provision(), runtimeUrl, 'provisions with the extension present');
          }
          await admin.unsafe(bypass.setup);
          await assert.rejects(provision(), bypass.message);
        } finally {
          await admin.unsafe(bypass.undo);
        }
        await provision();
      });
    }
  } finally {
    await admin.end({ timeout: 1 });
    await cluster.unsafe(`drop database if exists ${DATABASE} with (force)`);
    await cluster.unsafe(`drop role if exists ${ROLE}`);
    await cluster.end({ timeout: 1 });
  }
});

// Lanes on sibling databases of one cluster share the cluster-wide role and must agree on it.
test('concurrent provisioning across sibling databases converges on one credential', async t => {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) {
    if (required) assert.fail('DATABASE_URL is required.');
    t.skip('DATABASE_URL is required for the runtime role concurrency test');
    return;
  }
  const role = `interdomestik_e2e_runtime_c${suffix}`;
  const databases = [0, 1, 2, 3].map(index => `e2e_role_race_${suffix}_${index}`);
  const cluster = openDisposableClient(adminUrl, { applicationName: 'runtime_posture_cluster' });
  try {
    for (const database of databases) {
      await cluster.unsafe(`create database ${database}`);
      const scratch = new URL(adminUrl);
      scratch.pathname = `/${database}`;
      await withDisposableClient(
        scratch.toString(),
        { applicationName: 'runtime_race_journal' },
        sql => migrateJournal(sql, migrations)
      );
    }
    const urls = await Promise.all(
      databases.map(database =>
        provisionE2eRuntimeRole({
          adminUrl: Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString(),
          env: {},
          role,
        })
      )
    );
    const credentials = new Set(urls.map(url => new URL(url).password));
    assert.equal(credentials.size, 1, 'every lane derives the same cluster credential');
    for (const [index, url] of urls.entries()) {
      const runtime = openDisposableClient(url, { applicationName: 'runtime_race_probe' });
      try {
        const [row] = await runtime`select current_user as role, current_database() as db`;
        assert.deepEqual({ ...row }, { role, db: databases[index] });
      } finally {
        await runtime.end({ timeout: 1 });
      }
    }
  } finally {
    for (const database of databases) {
      await cluster.unsafe(`drop database if exists ${database} with (force)`);
    }
    await cluster.unsafe(`drop role if exists ${role}`);
    await cluster.end({ timeout: 1 });
  }
});
