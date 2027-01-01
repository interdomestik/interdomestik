import type { MigrationExecutionSql } from './migration-execution-contracts';
import { expressionToken } from './release-k1-catalog';
import type { JournalEntry } from './release-migration-journal';
import {
  deliveryOutcomesAnchor,
  leadPaymentSaleAnchor,
  privacyCapabilityRoles,
  privacyOwnerRoutines,
  privacyOwnerRoutinesAfter0134,
  privacyCopyAnchor,
  privacyReadRightsAnchor,
  privacyRequestsAnchor,
  privacyRightsAfter0130,
  privacyRightsAfter0131,
  privacyRightsAfter0132,
  privacyRightsAfter0133,
  privacyRightsAfter0134,
  privacyRightsAfter0136,
  recipientProofAnchor,
  sponsorMailOutcomesAnchor,
} from './release-privacy-owner-pins';

const inconsistent = 'PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT';

export function checkPrivacyOwnerAnchors(entries: readonly JournalEntry[]) {
  for (const { idx, tag, when, hash } of [
    privacyRequestsAnchor,
    privacyReadRightsAnchor,
    recipientProofAnchor,
    deliveryOutcomesAnchor,
    privacyCopyAnchor,
    sponsorMailOutcomesAnchor,
    leadPaymentSaleAnchor,
  ]) {
    if (entries.length <= idx) return;
    const entry = entries[idx];
    if (entry?.idx !== idx || entry.tag !== tag || entry.when !== when || entry.hash !== hash)
      throw new Error(inconsistent);
  }
}

export function checkPrivacyOwnerPrefix(count: number, ledgerCount: number, mapRevision: number) {
  if (ledgerCount > leadPaymentSaleAnchor.idx + 1) throw new Error(inconsistent);
  const routines =
    ledgerCount > privacyCopyAnchor.idx ? privacyOwnerRoutinesAfter0134 : privacyOwnerRoutines;
  const expected = ledgerCount <= privacyRequestsAnchor.idx ? 0 : routines.length;
  let expectedMap = 0;
  if (ledgerCount > recipientProofAnchor.idx) expectedMap = recipientProofAnchor.idx;
  if (ledgerCount > deliveryOutcomesAnchor.idx) expectedMap = deliveryOutcomesAnchor.idx;
  if (ledgerCount > privacyCopyAnchor.idx) expectedMap = privacyCopyAnchor.idx;
  if (count !== expected || mapRevision !== expectedMap) throw new Error(inconsistent);
}

export function queryPrivacyRights(sql: MigrationExecutionSql) {
  return sql<{ role_count: number; rights: string }[]>`
    WITH capabilities AS (
      SELECT oid, rolname FROM pg_catalog.pg_roles
      WHERE rolname = ANY (${[...privacyCapabilityRoles]}::text[])
    ), relations AS (
      SELECT c.oid, c.relkind, n.nspname, c.relname, c.relacl
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    ), acl_objects(kind, namespace, object_name, column_name, acl) AS (
      SELECT 'schema', nspname, pg_catalog.to_jsonb(nspname), NULL::name, nspacl
      FROM pg_catalog.pg_namespace WHERE nspacl IS NOT NULL
      UNION ALL
      SELECT 'relation:' || relkind::text, nspname, pg_catalog.to_jsonb(relname), NULL, relacl
      FROM relations WHERE relacl IS NOT NULL
      UNION ALL
      SELECT 'column:' || r.relkind::text, r.nspname, pg_catalog.to_jsonb(r.relname), a.attname, a.attacl
      FROM relations r JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid
      WHERE NOT a.attisdropped AND a.attacl IS NOT NULL
      UNION ALL
      SELECT 'routine:' || p.prokind::text, n.nspname, pg_catalog.jsonb_build_array(p.proname,
        ARRAY(SELECT pg_catalog.jsonb_build_array(tn.nspname, t.typname)
          FROM pg_catalog.unnest(p.proargtypes) WITH ORDINALITY args(type_id, position)
          JOIN pg_catalog.pg_type t ON t.oid = args.type_id
          JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace ORDER BY args.position)),
        NULL, p.proacl
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE p.proacl IS NOT NULL
      UNION ALL
      -- A NULL schema denotes global defaults. Keep the creator in the object identity,
      -- with a stable label for the migration principal across installations.
      SELECT 'default:' || d.defaclobjtype::text, n.nspname,
        CASE WHEN d.defaclrole = current_user::regrole THEN pg_catalog.jsonb_build_array('migration')
          ELSE pg_catalog.jsonb_build_array('role', pg_catalog.pg_get_userbyid(d.defaclrole)) END,
        NULL, d.defaclacl
      FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
    ), facts AS (
      SELECT pg_catalog.jsonb_build_array(o.kind, o.namespace, o.object_name, o.column_name,
        r.rolname, a.privilege_type, a.is_grantable)::text AS fact
      FROM acl_objects o CROSS JOIN LATERAL pg_catalog.aclexplode(o.acl) a
      JOIN capabilities r ON r.oid = a.grantee
      UNION ALL
      SELECT pg_catalog.jsonb_build_array('policy', n.nspname, c.relname, p.polname,
        p.polcmd, p.polpermissive, c.relrowsecurity, c.relforcerowsecurity,
        ARRAY(SELECT label::jsonb FROM pg_catalog.unnest(p.polroles) AS ids(id)
          CROSS JOIN LATERAL (SELECT CASE WHEN id = 0 THEN pg_catalog.jsonb_build_array('PUBLIC')
            WHEN id = current_user::regrole THEN pg_catalog.jsonb_build_array('migration')
            ELSE pg_catalog.jsonb_build_array('role', pg_catalog.pg_get_userbyid(id)) END::text AS label) names
          ORDER BY label COLLATE "C"),
        pg_catalog.regexp_replace(pg_catalog.pg_get_expr(p.polqual, p.polrelid), ${expressionToken}, '\\1', 'g'),
        pg_catalog.regexp_replace(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), ${expressionToken}, '\\1', 'g'))::text
      FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE EXISTS (SELECT FROM capabilities r WHERE r.oid = ANY (p.polroles))
    )
    SELECT (SELECT count(*)::int FROM capabilities) AS role_count,
      pg_catalog.md5(coalesce(pg_catalog.string_agg(fact, pg_catalog.chr(10) ORDER BY fact COLLATE "C"), '')) AS rights
    FROM facts
  `;
}

export async function verifyPrivacyOwnerRights(sql: MigrationExecutionSql, ledgerCount: number) {
  if (ledgerCount > leadPaymentSaleAnchor.idx + 1) throw new Error(inconsistent);
  const [observed] = await queryPrivacyRights(sql);
  const beforePrivacy = ledgerCount <= privacyRequestsAnchor.idx;
  let pin = privacyRightsAfter0131;
  if (ledgerCount === privacyRequestsAnchor.idx + 1) pin = privacyRightsAfter0130;
  if (ledgerCount === recipientProofAnchor.idx + 1) pin = privacyRightsAfter0132;
  if (ledgerCount === deliveryOutcomesAnchor.idx + 1) pin = privacyRightsAfter0133;
  if (ledgerCount > privacyCopyAnchor.idx) pin = privacyRightsAfter0134;
  if (ledgerCount > leadPaymentSaleAnchor.idx) pin = privacyRightsAfter0136;
  const privacy_acl_rejected = beforePrivacy
    ? observed?.role_count !== 0
    : observed?.role_count !== privacyCapabilityRoles.length || observed.rights !== pin;
  if (privacy_acl_rejected) throw new Error('PUBLIC_FOREIGN_OWNER_UNADMITTED');
}

export function queryPrivacyOwnerAdmission(sql: MigrationExecutionSql) {
  return sql`
    WITH expected AS (
      SELECT * FROM pg_catalog.jsonb_to_recordset(
        CASE WHEN pg_catalog.to_regprocedure('public.privacy_use_role_check(text,integer,text)') IS NOT NULL
          THEN ${JSON.stringify(privacyOwnerRoutinesAfter0134)}::text::jsonb
          ELSE ${JSON.stringify(privacyOwnerRoutines)}::text::jsonb END)
        AS spec(signature text, owner text, definition text, executors text[])
    ), capabilities AS (
      SELECT * FROM pg_catalog.pg_roles WHERE rolname = ANY (${[...privacyCapabilityRoles]}::text[])
    ), routines AS (
      SELECT p.oid, p.proowner, p.proacl,
        p.proowner = c.oid AS owner_ok,
        p.prokind = 'f' AND p.prosupport = 0::oid AND NOT p.proleakproof
          AND (expected.definition = actual.definition OR actual.map_revision <> 0) AS definition_ok,
        actual.map_revision,
        expected.executors
      FROM expected JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(expected.signature)
      LEFT JOIN capabilities c ON c.rolname = expected.owner
      CROSS JOIN LATERAL (
        SELECT pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) AS definition
      ) rendered
      CROSS JOIN LATERAL (
        SELECT rendered.definition, CASE
          WHEN expected.signature <> 'public.privacy_map_gaps()' THEN 0
          WHEN rendered.definition = ${recipientProofAnchor.gapClassifierDefinition} THEN ${recipientProofAnchor.idx}::int
          WHEN rendered.definition = ${deliveryOutcomesAnchor.gapClassifierDefinition} THEN ${deliveryOutcomesAnchor.idx}::int
          WHEN rendered.definition = ${privacyCopyAnchor.gapClassifierDefinition} THEN ${privacyCopyAnchor.idx}::int
          ELSE 0 END AS map_revision
      ) actual
    ), owned AS (
      SELECT d.dbid, d.classid, d.objid, d.objsubid, d.refobjid
      FROM pg_catalog.pg_shdepend d JOIN capabilities c ON c.oid = d.refobjid
      WHERE d.refclassid = 'pg_catalog.pg_authid'::regclass AND d.deptype = 'o'
    ), allowed_owned AS (
      SELECT db.oid, 'pg_catalog.pg_proc'::regclass::oid, p.oid, 0, p.proowner
      FROM routines p CROSS JOIN pg_catalog.pg_database db
      WHERE p.owner_ok AND db.datname = pg_catalog.current_database()
    )
    SELECT COALESCE((SELECT max(map_revision) FROM routines), 0) AS privacy_map_revision,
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
