import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import { a1RuntimeAuthority } from '../../../../scripts/ci/runtime-attestation/enrol-privileges.mjs';
import type { DisposableClient } from '../../src/disposable-client';
import * as schema from '../../src/schema';
import {
  classifyA1RecoveryBaseline,
  classifyJournalBaseline,
} from '../../src/seed-first-build/classify';
import { dropResetRuntime, readRuntimeAuthority } from '../../src/staging-pg17-reset/authority';
import { readResetClosure } from '../../src/staging-pg17-reset/closure';
import { runtimeRole } from '../../src/staging-pg17-reset/contract';
import { readResetRoots } from '../../src/staging-pg17-reset/inventory';
import { runSequentially } from '../in-order';

type Session = postgres.ReservedSql<Record<never, never>>;

export function recoveryFixtureUrl() {
  const text = process.env.DATABASE_URL ?? '';
  const marker = process.env.INTERDOMESTIK_PG17_FIXTURE_MARKER ?? '';
  const match =
    /^postgresql:\/\/a1_recovery_fixture:([a-f0-9]{48})@127\.0\.0\.1:([1-9]\d{0,4})\/postgres$/u.exec(
      text
    );
  assert.ok(
    match?.[0] === text &&
      Number(match[2]) <= 65535 &&
      /^[a-f0-9]{48}$/u.test(marker) &&
      marker !== match[1] &&
      /^[a-f0-9]{40}$/u.test(process.env.GITHUB_SHA ?? '') &&
      process.env.A1_PG17_RECOVERY_CHECKOUT_SHA === process.env.GITHUB_SHA &&
      process.env.REQUIRE_STAGING_PG17_FRESH_RELEASE === '1' &&
      !process.env.DATABASE_URL_RLS &&
      !process.env.SEED_TARGET_CONFIRM &&
      !Object.keys(process.env).some(key => key.startsWith('PG')),
    'recovery fixture inputs refused'
  );
  return { url: new URL(text), marker };
}

export async function assertNoRoleDependencies(sql: DisposableClient, oid: string) {
  const rows = await sql`SELECT deptype FROM pg_catalog.pg_shdepend
    WHERE refclassid = 'pg_catalog.pg_authid'::regclass AND refobjid = ${oid}::oid`;
  assert.equal(rows.length, 0);
}

// The recovery reader alone may compare a validated pair with the fresh owner-only pin.
async function proveRecoveryBaseline(admin: DisposableClient) {
  await drizzle(admin, { schema }).transaction(async tx => {
    await tx.execute(sql`SET LOCAL ROLE postgres`);
    await tx.execute(sql`SET LOCAL IntervalStyle = 'postgres'`);
    const refused = { baseline: false, reason: 'schema-differs' };
    assert.deepEqual(await classifyJournalBaseline(tx), refused);
    assert.deepEqual(await classifyA1RecoveryBaseline(tx), { baseline: true });
    const table = 'public.membership_prior_paid_list_revisions';
    const pair = ['wp18_revision_read', 'wp18_revision_approve'];
    const drifts = [
      pair.map(
        name => `ALTER POLICY ${name} ON ${table} TO CURRENT_USER, interdomestik_runtime_rls, anon`
      ),
      [
        `ALTER POLICY office_journal_k1_reader ON ${table} TO CURRENT_USER, interdomestik_runtime_rls`,
      ],
      [`REVOKE SELECT (tenant_id) ON ${table} FROM interdomestik_runtime_rls`],
      [`ALTER POLICY wp18_revision_read ON ${table} TO CURRENT_USER`],
      pair.map(name => `ALTER POLICY ${name} ON ${table} TO CURRENT_USER`),
      [`ALTER POLICY wp18_revision_read ON ${table} USING (false)`],
    ];
    await runSequentially(drifts, async statements => {
      await tx.execute(sql`SAVEPOINT baseline_drift`);
      await runSequentially(statements, async statement => {
        await tx.execute(sql.raw(statement));
      });
      assert.deepEqual(await classifyA1RecoveryBaseline(tx), refused, statements.join(', '));
      await tx.execute(sql`ROLLBACK TO SAVEPOINT baseline_drift`);
      await tx.execute(sql`RELEASE SAVEPOINT baseline_drift`);
    });
    assert.deepEqual(await classifyA1RecoveryBaseline(tx), { baseline: true });
  });
}

// Exercise both readers before enrollment adds the marker (outside the reset closure).
export async function proveRuntimeDependencies(admin: DisposableClient) {
  await proveRecoveryBaseline(admin);
  const sql = await admin.reserve();
  try {
    await sql`BEGIN`;
    await sql`SET LOCAL search_path = pg_catalog`;
    await sql`SET LOCAL ROLE postgres`;
    const readClosure = async () => readResetClosure(sql, await readResetRoots(sql));
    const closure = await readClosure();
    const recovery = () => a1RuntimeAuthority(sql, runtimeRole);
    const state = await recovery();
    assert.ok(state);
    assert.equal((await readRuntimeAuthority(sql, closure)).oid, state.oid);
    assert.deepEqual(
      state.application
        .flatMap((row: { policy: string | null }) => row.policy ?? [])
        .sort((a: string, b: string) => a.localeCompare(b)),
      ['wp18_revision_approve', 'wp18_revision_read']
    );
    await sql`RESET ROLE`;
    const drifts = [
      [
        'r',
        3,
        'CREATE POLICY extra ON public.membership_prior_paid_list_revisions TO interdomestik_runtime_rls USING (false)',
      ],
      [
        'r',
        3,
        'CREATE POLICY wp18_revision_read ON public.claim_counters TO interdomestik_runtime_rls USING (false)',
      ],
      [
        'r',
        2,
        'REVOKE SELECT (tenant_id) ON public.membership_prior_paid_list_revisions FROM interdomestik_runtime_rls',
      ],
      ['o', 1, 'CREATE SCHEMA a1_owned AUTHORIZATION interdomestik_runtime_rls'],
      ['i', 1, 'ALTER EXTENSION btree_gist ADD TABLE public.claim_counters'],
    ] as const;
    await runSequentially(drifts, async ([kind, minimum, statement]) => {
      await sql`SAVEPOINT drift`;
      await sql.unsafe(statement);
      await sql`SET LOCAL ROLE postgres`;
      const rows = await sql`SELECT objid FROM pg_catalog.pg_shdepend
        WHERE refclassid = 'pg_catalog.pg_authid'::regclass AND refobjid = ${state.oid}::oid
          AND deptype = ${kind}`;
      assert.ok(rows.length >= minimum, statement);
      await assert.rejects(recovery, { code: 'A1_RUNTIME_ACL_REFUSED' }, statement);
      // Put even the injected policies inside the closure, so only the authority rule can refuse.
      const current = kind === 'r' ? await readClosure() : closure;
      await assert.rejects(
        () => readRuntimeAuthority(sql, current),
        { message: 'A1_RESET_AUTHORITY_REFUSED' },
        statement
      );
      await sql`ROLLBACK TO SAVEPOINT drift`;
    });
    await sql`DROP OWNED BY ${sql(runtimeRole)}`;
    await sql`SET LOCAL ROLE postgres`;
    await dropResetRuntime(sql, state.oid);
    await assertNoRoleDependencies(sql, state.oid);
  } finally {
    await sql`ROLLBACK`;
    sql.release();
  }
}

export async function resetFixtureAuthority(sql: Session) {
  const [authority] = await sql<{ digest: string | null; runtimePresent: boolean }[]>`
    WITH runtime AS (SELECT * FROM pg_catalog.pg_roles
      WHERE rolname = 'interdomestik_reset_fixture_runtime')
    SELECT EXISTS (SELECT 1 FROM runtime) AS "runtimePresent",
      (SELECT encode(sha256(convert_to(jsonb_build_object(
        'role', to_jsonb(runtime) - 'rolpassword',
        'memberships', (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.oid)
          FROM pg_catalog.pg_auth_members m
          WHERE runtime.oid IN (m.roleid,m.member,m.grantor)),
        'ownership_and_grants', (SELECT jsonb_agg(to_jsonb(d)
          ORDER BY d.dbid,d.classid,d.objid,d.objsubid,d.deptype)
          FROM pg_catalog.pg_shdepend d
          WHERE d.refclassid='pg_authid'::regclass AND d.refobjid=runtime.oid),
        'default_grants', (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.oid)
          FROM pg_catalog.pg_default_acl a
          WHERE a.defaclrole=runtime.oid OR EXISTS
            (SELECT 1 FROM pg_catalog.aclexplode(a.defaclacl) e
             WHERE runtime.oid IN (e.grantee,e.grantor)))
      )::text,'UTF8')),'hex') FROM runtime) AS digest`;
  if (!authority) throw new Error('RESET_FIXTURE_AUTHORITY_REFUSED');
  return authority;
}

export async function createResetFixtureRuntime(sql: Session) {
  await sql`CREATE ROLE interdomestik_reset_fixture_runtime NOLOGIN NOINHERIT`;
  await sql`GRANT SELECT (id) ON public.reset_accounts TO interdomestik_reset_fixture_runtime`;
  // As in 0129, the reset must release the policy dependency with the table before DROP ROLE.
  await sql`CREATE POLICY reset_runtime_anchor ON public.reset_accounts FOR SELECT
    TO CURRENT_USER, interdomestik_reset_fixture_runtime USING (false)`;
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT ON TABLES TO interdomestik_reset_fixture_runtime`;
}

export async function removeResetFixtureRuntime(sql: Session) {
  const [{ oid }] =
    await sql`SELECT 'interdomestik_reset_fixture_runtime'::regrole::oid::text AS oid`;
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public
    REVOKE SELECT ON TABLES FROM interdomestik_reset_fixture_runtime`;
  await assertNoRoleDependencies(sql, oid);
  await sql`DROP ROLE interdomestik_reset_fixture_runtime`;
  await assertNoRoleDependencies(sql, oid);
}

export async function removeProvisionedRuntime(sql: DisposableClient) {
  const [{ oid }] = await sql`SELECT ${runtimeRole}::regrole::oid::text AS oid`;
  const pair = () => sql`SELECT cardinality(polroles) AS n,
      ${oid}::oid = ANY(polroles) AS includes_runtime,
      c.relowner = ANY(polroles) AS includes_owner
    FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid = p.polrelid WHERE
      polrelid='public.membership_prior_paid_list_revisions'::regclass
      AND polname IN ('wp18_revision_read','wp18_revision_approve')`;
  const expected = (n: number) => ({ n, includes_runtime: n === 2, includes_owner: true });
  assert.deepEqual([...(await pair())], [expected(2), expected(2)]);
  await sql`DROP OWNED BY ${sql(runtimeRole)}`;
  assert.deepEqual([...(await pair())], [expected(1), expected(1)]);
  await assertNoRoleDependencies(sql, oid);
  await sql`DROP ROLE ${sql(runtimeRole)}`;
  await assertNoRoleDependencies(sql, oid);
}
