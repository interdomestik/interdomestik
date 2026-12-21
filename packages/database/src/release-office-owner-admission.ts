import type { MigrationExecutionSql } from './migration-execution-contracts';
import type { JournalEntry } from './release-migration-journal';
import {
  officeCapabilityRoles,
  officeMigrationOwnedRoutines,
  officeOwnerAnchor,
  officeOwnerRole,
  officeOwnerRoutines,
} from './release-office-owner-pins';

const inconsistent = 'PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT';

export function checkOfficeOwnerAnchor(entries: readonly JournalEntry[]) {
  if (entries.length <= officeOwnerAnchor.idx) return;
  const entry = entries[officeOwnerAnchor.idx];
  if (
    entry?.idx !== officeOwnerAnchor.idx ||
    entry.tag !== officeOwnerAnchor.tag ||
    entry.when !== officeOwnerAnchor.when ||
    entry.hash !== officeOwnerAnchor.hash
  )
    throw new Error(inconsistent);
}

export function checkOfficeOwnerPrefix(count: number, ledgerCount: number) {
  if (count !== (ledgerCount <= officeOwnerAnchor.idx ? 0 : officeOwnerRoutines.length))
    throw new Error(inconsistent);
}

/**
 * Billing's own foreign-owner admission (staff-intake PR 3). The Billing command owner may own
 * exactly the pinned routines with exact definitions and executors; its roles keep the no-login,
 * non-inheriting posture with no member but the migration principal's ADMIN-only grant; no generic
 * runtime or provider role can reach a capability or a routine.
 */
export function queryOfficeOwnerAdmission(sql: MigrationExecutionSql) {
  return sql`
    WITH expected AS (
      SELECT * FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(officeOwnerRoutines)}::text::jsonb)
        AS spec(signature text, definition text, executors text[])
    ), capability AS (
      SELECT * FROM pg_catalog.pg_roles WHERE rolname = ${officeOwnerRole}
    ), capabilities AS (
      SELECT * FROM pg_catalog.pg_roles
      WHERE rolname = ANY (${[...officeCapabilityRoles]}::text[])
    ), routines AS (
      SELECT p.oid, p.proowner, p.prokind, p.proacl, p.prosupport, p.proleakproof,
        p.proowner = c.oid AS owner_ok,
        expected.definition = pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) AS definition_ok,
        expected.executors
      FROM expected JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(expected.signature)
      LEFT JOIN capability c ON true
    ), owned AS (
      SELECT d.dbid, d.classid, d.objid, d.objsubid FROM pg_catalog.pg_shdepend d
      JOIN capability c ON c.oid = d.refobjid
      WHERE d.refclassid = 'pg_catalog.pg_authid'::regclass AND d.deptype = 'o'
    ), allowed_owned AS (
      SELECT db.oid, 'pg_catalog.pg_proc'::regclass::oid, p.oid, 0
      FROM routines p JOIN capability c ON p.proowner = c.oid
      CROSS JOIN pg_catalog.pg_database db WHERE db.datname = pg_catalog.current_database()
    ), generic_runtime AS (
      SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
        OR rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
    )
    SELECT (SELECT count(*)::int FROM routines) AS office_identity_count,
      (SELECT count(*)::int FROM routines r WHERE r.owner_ok AND r.definition_ok) AS office_foreign_count,
      EXISTS (SELECT * FROM owned EXCEPT ALL SELECT * FROM allowed_owned)
        OR EXISTS (SELECT * FROM allowed_owned EXCEPT ALL SELECT * FROM owned)
        OR EXISTS (SELECT FROM routines WHERE owner_ok IS NOT TRUE)
        AS office_ownership_rejected,
      EXISTS (SELECT FROM capabilities c WHERE
        c.rolcanlogin OR c.rolinherit OR c.rolbypassrls OR c.rolsuper OR c.rolcreaterole
        OR c.rolcreatedb OR c.rolreplication
        OR (c.rolname = ${officeOwnerRole}
          AND pg_catalog.has_schema_privilege(c.oid, 'public', 'CREATE'))
        OR EXISTS (SELECT FROM pg_catalog.pg_auth_members g WHERE g.member = c.oid)
        OR (c.rolname = ${officeOwnerRole} AND EXISTS (SELECT FROM pg_catalog.pg_auth_members g
          WHERE g.roleid = c.oid AND (g.member <> current_user::regrole OR g.grantor <> 10::oid
            OR NOT g.admin_option OR g.inherit_option OR g.set_option))))
        OR EXISTS (SELECT FROM generic_runtime r CROSS JOIN capabilities c
          WHERE pg_catalog.pg_has_role(r.oid, c.oid, 'USAGE') OR pg_catalog.pg_has_role(r.oid, c.oid, 'SET'))
        AS office_role_rejected,
      EXISTS (SELECT FROM pg_catalog.pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 7) = 'office_'
          AND p.proname <> ALL (${[...officeMigrationOwnedRoutines]}::text[])
          AND NOT EXISTS (SELECT FROM routines r WHERE r.oid = p.oid))
      OR EXISTS (SELECT FROM routines WHERE definition_ok IS NOT TRUE OR prokind <> 'f'
        OR prosupport <> 0::oid OR proleakproof) AS office_definition_rejected,
      EXISTS (
        SELECT FROM routines p WHERE p.executors IS DISTINCT FROM ARRAY(
          SELECT CASE WHEN acl.grantee = current_user::regrole THEN 'MIGRATION'
            ELSE coalesce(r.rolname::text, 'PUBLIC') END
          FROM pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) acl
          LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
          WHERE acl.grantee <> p.proowner ORDER BY 1
        ) OR EXISTS (SELECT FROM pg_catalog.aclexplode(p.proacl) acl
          WHERE acl.grantee <> p.proowner AND acl.is_grantable)
      ) OR EXISTS (SELECT FROM routines p CROSS JOIN generic_runtime r
        WHERE pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE')) AS office_acl_rejected
  `;
}
