import { resolveLedgerOwner, type LedgerOwner } from '../migration-ledger-catalog';
import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { wp12RoutineIdentities } from '../release-foreign-owner-admissions';
import { queryWp08OwnerAdmission } from '../release-wp08-owner-admission';
import { wp08OwnerRole, wp08OwnerRoutines } from '../release-wp08-owner-pins';
import { executor, refuse, runtimeRole, seal } from './contract';
import { closureContains, type readResetClosure } from './closure';

export const routineOwners = [...new Set(wp12RoutineIdentities.map(identity => identity.owner))];

export async function readRoutineAuthority(sql: Session, owner?: LedgerOwner) {
  const oid = owner ? await resolveLedgerOwner(sql, owner) : null;
  const rows = await sql<{ flags: unknown; edges: unknown; admin: boolean; clean: boolean }[]>`
    SELECT to_jsonb(r) - 'rolpassword' AS flags,
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.oid) FROM pg_catalog.pg_auth_members m
        WHERE r.oid IN (m.roleid,m.member,m.grantor)) AS edges,
      EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.roleid = r.oid
        AND m.member = coalesce(${oid}::oid, current_user::regrole::oid) AND m.grantor = 10
        AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option) AS admin,
      NOT pg_catalog.pg_has_role(coalesce(${oid}::oid, current_user::regrole::oid),r.oid,'SET')
        AND NOT pg_catalog.pg_has_role(coalesce(${oid}::oid, current_user::regrole::oid),r.oid,'USAGE')
        AND NOT r.rolcanlogin AND NOT r.rolinherit AND NOT r.rolbypassrls AND NOT r.rolsuper
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
        AND NOT pg_catalog.has_schema_privilege(r.oid,'public','CREATE')
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m
          WHERE r.oid IN (m.roleid,m.member,m.grantor)
            AND NOT (m.roleid = r.oid AND m.member = coalesce(${oid}::oid, current_user::regrole::oid) AND m.grantor = 10
              AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)) AS clean
    FROM pg_catalog.pg_roles r WHERE r.rolname IN ${sql(routineOwners)} ORDER BY r.oid`;
  if (rows.length !== routineOwners.length || rows.some(row => !row.admin || !row.clean))
    refuse('AUTHORITY_REFUSED');
  return seal(rows);
}

async function requireTemporarySet(sql: Session, owner: string) {
  const [edge] = await sql<{ allowed: boolean }[]>`
    SELECT set_option AND NOT admin_option AND NOT inherit_option AS allowed
    FROM pg_catalog.pg_auth_members WHERE roleid = ${owner}::regrole
      AND member = current_user::regrole AND grantor = current_user::regrole`;
  if (edge?.allowed !== true) refuse('AUTHORITY_REFUSED');
}

export async function asRoutineOwner(sql: Session, owner: string, work: () => Promise<void>) {
  try {
    await sql`GRANT ${sql(owner)} TO CURRENT_USER
      WITH SET TRUE, INHERIT FALSE, ADMIN FALSE GRANTED BY CURRENT_USER`;
    await requireTemporarySet(sql, owner);
    await sql`SET LOCAL ROLE ${sql(owner)}`;
    await work();
    await sql`SET LOCAL ROLE NONE`;
    await sql`REVOKE ${sql(owner)} FROM CURRENT_USER GRANTED BY CURRENT_USER RESTRICT`;
  } catch {
    // Any failure here aborts the surrounding transaction, including the temporary edge.
    refuse('AUTHORITY_REFUSED');
  }
}

type RuntimeAcl = {
  classid: string;
  oid: string;
  subid: number;
  schema: string | null;
  namespace: boolean;
  safe: boolean;
  grants: unknown;
};

async function readRuntimeAcl(sql: Session, oid: string): Promise<RuntimeAcl[]> {
  return sql<RuntimeAcl[]>`
    SELECT d.classid::text,d.objid::text AS oid,d.objsubid AS subid,
      coalesce(ns.nspname,sch.nspname) AS schema, sch.oid IS NOT NULL AS namespace,
      d.dbid = db.oid AND d.deptype = 'a' AND a.safe AS safe, a.grants
    FROM pg_catalog.pg_shdepend d
    JOIN pg_catalog.pg_database db ON db.datname = pg_catalog.current_database()
    LEFT JOIN pg_catalog.pg_class c ON d.classid = 'pg_catalog.pg_class'::regclass AND c.oid = d.objid
    LEFT JOIN pg_catalog.pg_attribute col ON col.attrelid = c.oid AND col.attnum = d.objsubid
    LEFT JOIN pg_catalog.pg_proc p ON d.classid = 'pg_catalog.pg_proc'::regclass AND p.oid = d.objid
    LEFT JOIN pg_catalog.pg_type t ON d.classid = 'pg_catalog.pg_type'::regclass AND t.oid = d.objid
    LEFT JOIN pg_catalog.pg_namespace sch ON d.classid = 'pg_catalog.pg_namespace'::regclass
      AND sch.oid = d.objid
    LEFT JOIN pg_catalog.pg_namespace ns ON ns.oid = coalesce(c.relnamespace,p.pronamespace,t.typnamespace)
    CROSS JOIN LATERAL (
      SELECT count(*) > 0 AND bool_and(g.grantee = ${oid}::oid
        AND g.grantor <> ${oid}::oid AND NOT g.is_grantable) AS safe,
        jsonb_agg(to_jsonb(g) ORDER BY g.grantor,g.grantee,g.privilege_type) AS grants
      FROM pg_catalog.aclexplode(CASE WHEN d.objsubid = 0
        THEN coalesce(c.relacl,p.proacl,t.typacl,sch.nspacl) ELSE col.attacl END) g
      WHERE ${oid}::oid IN (g.grantee,g.grantor)
    ) a
    WHERE d.refclassid = 'pg_catalog.pg_authid'::regclass AND d.refobjid = ${oid}::oid
    ORDER BY d.dbid,d.classid,d.objid,d.objsubid,d.deptype`;
}

export async function readRuntimeAuthority(
  sql: Session,
  closure: Awaited<ReturnType<typeof readResetClosure>>,
  owner?: LedgerOwner
) {
  const [role] = await sql<{ oid: string; flags: unknown; edges: unknown; allowed: boolean }[]>`
    SELECT r.oid::text,to_jsonb(r)-'rolpassword' AS flags,e.edges,
      me.rolcreaterole AND NOT me.rolsuper AND r.rolcanlogin
        AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
        AND e.allowed AS allowed
    FROM pg_catalog.pg_roles r, pg_catalog.pg_roles me,
    LATERAL (
      SELECT count(*) = 1 AND bool_and(m.roleid = r.oid AND m.member = me.oid AND m.grantor = 10
        AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option) AS allowed,
        jsonb_agg(to_jsonb(m) ORDER BY m.oid) AS edges
      FROM pg_catalog.pg_auth_members m WHERE r.oid IN (m.roleid,m.member,m.grantor)
    ) e WHERE r.rolname = ${runtimeRole} AND me.rolname = ${executor}
      AND (${owner?.oid ?? null}::text IS NULL OR (me.oid::text = ${owner?.oid ?? null}
        AND me.rolname::text = ${owner?.name ?? null}))`;
  if (role?.allowed !== true) refuse('AUTHORITY_REFUSED');
  const acl = await readRuntimeAcl(sql, role.oid);
  if (
    acl.some(
      item =>
        item.safe !== true ||
        !(closureContains(closure, item) || (item.namespace && item.schema === 'public'))
    )
  )
    refuse('AUTHORITY_REFUSED');
  return { oid: role.oid, digest: seal([role, acl]) };
}

export async function dropResetRuntime(sql: Session, oid: string) {
  // The closure removed object and column ACLs with their objects. The sole allowed survivor is
  // the reviewed public-schema ACL. Leave the original creator edge in place through DROP ROLE.
  await sql`REVOKE ALL ON SCHEMA public FROM ${sql(runtimeRole)} RESTRICT`;
  if ((await readRuntimeAcl(sql, oid)).length !== 0) refuse('AUTHORITY_REFUSED');
  await sql`DROP ROLE ${sql(runtimeRole)}`;
  const [state] = await sql<{ absent: boolean }[]>`
    SELECT NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = ${runtimeRole}
      OR oid = ${oid}::oid)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members
        WHERE ${oid}::oid IN (roleid,member,grantor)) AS absent`;
  if (state?.absent !== true || (await readRuntimeAcl(sql, oid)).length)
    refuse('AUTHORITY_REFUSED');
}

export async function requireFreshCapabilityRole(
  sql: Session,
  replayed: boolean,
  owner?: LedgerOwner
) {
  if (!replayed) {
    const [state] = await sql<{ absent: boolean }[]>`
      SELECT NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = ${wp08OwnerRole}) AS absent`;
    if (state?.absent !== true) refuse('AUTHORITY_REFUSED');
    return;
  }
  const [state] = await queryWp08OwnerAdmission(sql, owner);
  if (
    state?.wp08_identity_count !== wp08OwnerRoutines.length ||
    state.wp08_foreign_count !== wp08OwnerRoutines.length ||
    state.wp08_ownership_rejected !== false ||
    state.wp08_role_rejected !== false ||
    state.wp08_definition_rejected !== false ||
    state.wp08_acl_rejected !== false
  )
    refuse('AUTHORITY_REFUSED');
}
