import assert from 'node:assert/strict';
import type postgres from 'postgres';
import type { DisposableClient } from '../../src/disposable-client';
import { runtimeRole } from '../../src/staging-pg17-reset/contract';

type Session = postgres.ReservedSql<Record<never, never>>;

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
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public
    REVOKE SELECT ON TABLES FROM interdomestik_reset_fixture_runtime`;
  await sql`DROP ROLE interdomestik_reset_fixture_runtime`;
}

export async function removeProvisionedRuntime(sql: DisposableClient) {
  const pair = () => sql`SELECT cardinality(polroles) AS n,
      ${runtimeRole}::regrole = ANY(polroles) AS includes_runtime,
      current_user::regrole = ANY(polroles) AS includes_owner FROM pg_policy WHERE
      polrelid='public.membership_prior_paid_list_revisions'::regclass
      AND polname IN ('wp18_revision_read','wp18_revision_approve')`;
  const expected = (n: number) => ({ n, includes_runtime: n === 2, includes_owner: true });
  assert.deepEqual([...(await pair())], [expected(2), expected(2)]);
  await sql`DROP OWNED BY ${sql(runtimeRole)}`;
  assert.deepEqual([...(await pair())], [expected(1), expected(1)]);
  await sql`DROP ROLE ${sql(runtimeRole)}`;
}
