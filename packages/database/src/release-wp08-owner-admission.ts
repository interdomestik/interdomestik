import type { LedgerOwner } from './migration-ledger-catalog';
import type { MigrationExecutionSql } from './migration-execution-contracts';
import type { JournalEntry } from './release-migration-journal';
import { wp08OwnerAnchor, wp08OwnerRole, wp08OwnerRoutines } from './release-wp08-owner-pins';

const inconsistent = 'PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT';
const searchPathHash = '20bd6867b3d59c73bbacde2d9a7e7acd1be5b3c154993be84f528ba9d185bd6d';
const rowSecurityHash = '5c1033f20729376065f1c2ea0e1af2b9b4807444168ac373a6b609b58c6331be';

export function checkWp08OwnerAnchor(entries: readonly JournalEntry[]) {
  if (entries.length <= wp08OwnerAnchor.idx) return;
  const entry = entries[wp08OwnerAnchor.idx];
  if (
    entry?.idx !== wp08OwnerAnchor.idx ||
    entry.tag !== wp08OwnerAnchor.tag ||
    entry.when !== wp08OwnerAnchor.when ||
    entry.hash !== wp08OwnerAnchor.hash
  )
    throw new Error(inconsistent);
}

export function checkWp08OwnerPrefix(count: number, ledgerCount: number) {
  if (count !== (ledgerCount <= wp08OwnerAnchor.idx ? 0 : wp08OwnerRoutines.length))
    throw new Error(inconsistent);
}

export function queryWp08OwnerAdmission(sql: MigrationExecutionSql, owner?: LedgerOwner) {
  // Reset execution uses current_user. Independent readback supplies the pinned executor.
  return wp08OwnerQuery(sql, 'reset', owner);
}

export function queryWp08ReleaseObservation(sql: MigrationExecutionSql) {
  // Migration 0125 needs no temporary membership when the runner already has SET access.
  return wp08OwnerQuery(sql, 'release');
}

function wp08OwnerQuery(
  sql: MigrationExecutionSql,
  mode: 'reset' | 'release',
  owner?: LedgerOwner
) {
  return sql`
    WITH capability AS MATERIALIZED (
      SELECT * FROM pg_catalog.pg_roles WHERE rolname = ${wp08OwnerRole}
    ), migration_role AS MATERIALIZED (
      SELECT oid FROM pg_catalog.pg_roles WHERE CASE WHEN ${owner?.oid ?? null}::text IS NULL THEN rolname = current_user
        ELSE oid::text = ${owner?.oid ?? null} AND rolname::text = ${owner?.name ?? null} END
    ), runtime_roles AS MATERIALIZED (
      SELECT oid FROM pg_catalog.pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role')
        OR rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
    ), expected AS MATERIALIZED (
      SELECT * FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(wp08OwnerRoutines)}::text::jsonb)
        AS spec(signature text, arguments text, result text, language text, definer boolean,
          modes text, default_expression text, body_hash text)
    ), routines AS MATERIALIZED (
      SELECT p.oid, p.proowner, c.oid AS expected_owner, p.proacl,
        p.prokind = 'f' AND p.prosecdef = e.definer AND p.provolatile = 'v' AND p.proparallel = 'u'
          AND p.proretset = (e.modes IS NOT NULL)
          AND NOT p.proisstrict AND NOT p.proleakproof AND p.procost = 100
          AND p.prorows = CASE WHEN e.modes IS NULL THEN 0 ELSE 1000 END
          AND p.prosupport = 0::oid AND p.provariadic = 0::oid
          AND p.protrftypes IS NULL AND p.probin IS NULL AND p.prosqlbody IS NULL
          AND p.pronargdefaults = CASE WHEN e.default_expression IS NULL THEN 0 ELSE 1 END
          AND pg_catalog.pg_get_expr(p.proargdefaults, 0) IS NOT DISTINCT FROM e.default_expression
          AND pg_catalog.pg_get_function_identity_arguments(p.oid) = e.arguments
          AND pg_catalog.pg_get_function_result(p.oid) = e.result
          AND pg_catalog.array_to_string(p.proargmodes, '') IS NOT DISTINCT FROM e.modes
          AND p.proconfig IS NOT NULL
          AND ARRAY(
            SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(setting, 'UTF8')), 'hex')
            FROM pg_catalog.unnest(p.proconfig) WITH ORDINALITY settings(setting, position)
            ORDER BY position
          ) = CASE WHEN e.definer THEN ARRAY[${searchPathHash}, ${rowSecurityHash}]
            ELSE ARRAY[${searchPathHash}] END
          AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc, 'UTF8')), 'hex')
            = e.body_hash
          AND p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = e.language)
          AS definition_ok
      FROM expected e
      JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(e.signature)::oid
      LEFT JOIN capability c ON true
    ), dependencies AS MATERIALIZED (
      SELECT d.dbid, d.classid, d.objid, d.objsubid FROM pg_catalog.pg_shdepend d
      JOIN capability c ON d.refobjid = c.oid
      WHERE d.refclassid = 'pg_catalog.pg_authid'::regclass AND d.deptype = 'o'
    ), admitted AS MATERIALIZED (
      SELECT p.oid, p.proowner, p.definition_ok FROM routines p WHERE p.proowner = p.expected_owner
    ), admitted_dependencies AS MATERIALIZED (
      SELECT db.oid, 'pg_catalog.pg_proc'::regclass::oid, p.oid, 0
      FROM admitted p CROSS JOIN pg_catalog.pg_database db
      WHERE db.datname = pg_catalog.current_database()
    ), unsafe_role AS (
      SELECT FROM capability c CROSS JOIN migration_role m
      WHERE c.rolcanlogin OR c.rolinherit OR c.rolbypassrls OR c.rolsuper OR c.rolcreaterole
        OR c.rolcreatedb OR c.rolreplication
        OR pg_catalog.has_schema_privilege(c.oid, 'public', 'CREATE') IS NOT FALSE
        OR EXISTS (SELECT FROM pg_catalog.pg_auth_members g WHERE g.member = c.oid)
        OR (
          SELECT CASE WHEN count(*) = 0 THEN ${mode !== 'release'}::boolean
            ELSE count(*) <> 1 OR bool_and(g.member = m.oid AND g.grantor = 10::oid
              AND g.admin_option AND NOT g.inherit_option AND NOT g.set_option) IS NOT TRUE END
          FROM pg_catalog.pg_auth_members g WHERE g.roleid = c.oid
        )
        OR EXISTS (
          SELECT FROM runtime_roles r WHERE pg_catalog.pg_has_role(r.oid, c.oid, 'SET')
            OR pg_catalog.pg_has_role(r.oid, c.oid, 'USAGE')
        )
    )
    SELECT (SELECT count(*)::int FROM routines) AS wp08_identity_count,
      (SELECT count(*)::int FROM admitted, migration_role m
        WHERE proowner <> m.oid AND definition_ok IS TRUE) AS wp08_foreign_count,
      EXISTS (SELECT FROM routines WHERE proowner IS DISTINCT FROM expected_owner)
        OR NOT EXISTS (SELECT FROM migration_role)
        OR EXISTS (SELECT * FROM dependencies EXCEPT ALL SELECT * FROM admitted_dependencies)
        OR EXISTS (SELECT * FROM admitted_dependencies EXCEPT ALL SELECT * FROM dependencies)
        AS wp08_ownership_rejected,
      EXISTS (SELECT FROM unsafe_role) AS wp08_role_rejected,
      EXISTS (SELECT FROM admitted WHERE definition_ok IS NOT TRUE) AS wp08_definition_rejected,
      EXISTS (
        SELECT FROM routines p
        CROSS JOIN LATERAL pg_catalog.aclexplode(
          coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
        ) acl WHERE acl.grantee <> p.proowner
      ) OR EXISTS (
        SELECT FROM routines p CROSS JOIN runtime_roles r
        WHERE pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE')
      ) AS wp08_acl_rejected
  `;
}
