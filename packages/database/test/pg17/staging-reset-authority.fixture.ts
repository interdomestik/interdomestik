import type postgres from 'postgres';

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
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT ON TABLES TO interdomestik_reset_fixture_runtime`;
}

export async function removeResetFixtureRuntime(sql: Session) {
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public
    REVOKE SELECT ON TABLES FROM interdomestik_reset_fixture_runtime`;
  await sql`DROP ROLE interdomestik_reset_fixture_runtime`;
}
