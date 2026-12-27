import type { MigrationExecutionSql } from './migration-execution-contracts';
import type { JournalEntry } from './release-migration-journal';
import {
  privacyCapabilityRoles,
  privacyOwnerRoutines,
  privacyReadRightsAnchor,
  privacyRequestsAnchor,
  recipientProofAnchor,
} from './release-privacy-owner-pins';

const inconsistent = 'PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT';

export function checkPrivacyOwnerAnchors(entries: readonly JournalEntry[]) {
  for (const { idx, tag, when, hash } of [
    privacyRequestsAnchor,
    privacyReadRightsAnchor,
    recipientProofAnchor,
  ]) {
    if (entries.length <= idx) return;
    const entry = entries[idx];
    if (entry?.idx !== idx || entry.tag !== tag || entry.when !== when || entry.hash !== hash)
      throw new Error(inconsistent);
  }
}

export function checkPrivacyOwnerPrefix(count: number, ledgerCount: number, recipientMap: boolean) {
  const expected = ledgerCount <= privacyRequestsAnchor.idx ? 0 : privacyOwnerRoutines.length;
  if (count !== expected || recipientMap !== ledgerCount > recipientProofAnchor.idx)
    throw new Error(inconsistent);
}

export function queryPrivacyOwnerAdmission(sql: MigrationExecutionSql) {
  return sql`
    WITH expected AS (
      SELECT * FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(privacyOwnerRoutines)}::text::jsonb)
        AS spec(signature text, owner text, definition text, executors text[])
    ), capabilities AS (
      SELECT * FROM pg_catalog.pg_roles WHERE rolname = ANY (${[...privacyCapabilityRoles]}::text[])
    ), routines AS (
      SELECT p.oid, p.proowner, p.proacl,
        p.proowner = c.oid AS owner_ok,
        p.prokind = 'f' AND p.prosupport = 0::oid AND NOT p.proleakproof
          AND (expected.definition = pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid))
            OR (expected.signature = 'public.privacy_map_gaps()' AND
              pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) = ${recipientProofAnchor.gapClassifierDefinition}))
          AS definition_ok,
        expected.signature = 'public.privacy_map_gaps()' AND
          pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) = ${recipientProofAnchor.gapClassifierDefinition}
          AS recipient_map,
        expected.executors
      FROM expected JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(expected.signature)
      LEFT JOIN capabilities c ON c.rolname = expected.owner
    ), owned AS (
      SELECT d.dbid, d.classid, d.objid, d.objsubid, d.refobjid
      FROM pg_catalog.pg_shdepend d JOIN capabilities c ON c.oid = d.refobjid
      WHERE d.refclassid = 'pg_catalog.pg_authid'::regclass AND d.deptype = 'o'
    ), allowed_owned AS (
      SELECT db.oid, 'pg_catalog.pg_proc'::regclass::oid, p.oid, 0, p.proowner
      FROM routines p CROSS JOIN pg_catalog.pg_database db
      WHERE p.owner_ok AND db.datname = pg_catalog.current_database()
    )
    SELECT EXISTS (SELECT FROM routines WHERE recipient_map) AS privacy_recipient_map,
      (SELECT count(*)::int FROM routines) AS privacy_identity_count,
      (SELECT count(*)::int FROM routines WHERE owner_ok AND definition_ok) AS privacy_foreign_count,
      EXISTS (SELECT * FROM owned EXCEPT ALL SELECT * FROM allowed_owned)
        OR EXISTS (SELECT * FROM allowed_owned EXCEPT ALL SELECT * FROM owned)
        OR EXISTS (SELECT FROM routines WHERE owner_ok IS NOT TRUE) AS privacy_ownership_rejected,
      EXISTS (
        SELECT FROM capabilities r WHERE r.rolcanlogin OR r.rolinherit OR r.rolbypassrls OR r.rolsuper
          OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
          OR pg_catalog.has_schema_privilege(r.oid, 'public', 'CREATE')
          OR EXISTS (SELECT FROM pg_catalog.pg_auth_members m WHERE m.member = r.oid
            OR (m.roleid = r.oid AND NOT (m.member = current_user::regrole AND m.grantor = 10::oid
              AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)))
      ) AS privacy_role_rejected,
      EXISTS (SELECT FROM routines WHERE definition_ok IS NOT TRUE) AS privacy_definition_rejected,
      EXISTS (
        SELECT FROM routines p WHERE p.executors IS DISTINCT FROM ARRAY(
          SELECT coalesce(r.rolname::text, 'PUBLIC') COLLATE "C" FROM pg_catalog.aclexplode(
            coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
          ) a LEFT JOIN pg_catalog.pg_roles r ON r.oid = a.grantee
          WHERE a.grantee <> p.proowner ORDER BY 1
        ) OR EXISTS (SELECT FROM pg_catalog.aclexplode(p.proacl) a
          WHERE a.grantee <> p.proowner AND (a.privilege_type <> 'EXECUTE' OR a.is_grantable))
      ) AS privacy_acl_rejected
  `;
}
