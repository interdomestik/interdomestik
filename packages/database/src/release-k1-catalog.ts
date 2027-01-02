import {
  deliveryOutcomesAnchor,
  leadPaymentSaleAnchor,
  privacyCopyAnchor,
  privacyReadRightsAnchor,
  privacyRequestsAnchor,
  recipientProofAnchor,
  sponsorMailOutcomesAnchor,
} from './release-privacy-owner-pins';
import type { MigrationExecutionSql } from './migration-execution-contracts';
import {
  k1Anchor,
  wp18Anchor,
  fenceAnchor,
  k1OfficeIdx,
  k1OfficeSignature,
  k1PolicyAndPrivilegeShape,
  k1PolicyAndPrivilegeShapeAfterOffice,
  k1PolicyAndPrivilegeShapeAfterPrivacyRights,
  k1PolicyAndPrivilegeShapeAfterPrivacyCopy,
} from './release-k1-pins';

// pg_get_expr emits standard SQL quoting. Copy quoted spans (including adjacent
// spans for doubled quotes) and whole identifier tokens via group 1. Only the
// unquoted public. qualifier matches without a capture and is removed.
export const expressionToken = `public[.]|('[^']*'|"[^"]*"|[[:alnum:]_$]+)`;

// K1 and journal parity use the same independent witness, in the catalog statement's snapshot.
// A matching name is insufficient. Require the complete, direct 0127 receipt and revision grants,
// the provisioner's role posture, and both exact OID arrays (including the table owner).
export const wp18RevisionAudience = `
  wp18_tables AS (
    SELECT c.oid, c.relname, c.relowner, c.relacl FROM pg_catalog.pg_class c
    WHERE c.relnamespace = 'public'::regnamespace
      AND c.relname IN ('membership_import_receipts','membership_prior_paid_list_revisions')
  ), wp18_grants AS (
    SELECT t.relname, t.relowner, a.*, NULL::name AS column_name
    FROM wp18_tables t CROSS JOIN LATERAL pg_catalog.aclexplode(t.relacl) a
    UNION ALL
    SELECT t.relname, t.relowner, a.*, col.attname
    FROM wp18_tables t JOIN pg_catalog.pg_attribute col ON col.attrelid = t.oid
    CROSS JOIN LATERAL pg_catalog.aclexplode(col.attacl) a
    WHERE NOT col.attisdropped
  ), wp18_provisioned AS (
    SELECT g.grantee FROM wp18_grants g
    JOIN pg_catalog.pg_roles r ON r.oid = g.grantee
    WHERE r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
    GROUP BY g.grantee
    HAVING count(*) = 20 AND bool_and(g.grantor = g.relowner AND NOT g.is_grantable
      AND g.privilege_type IN ('SELECT','INSERT'))
      AND count(*) FILTER (WHERE g.relname = 'membership_import_receipts' AND g.column_name IS NULL) = 2
      AND count(*) FILTER (WHERE g.relname = 'membership_prior_paid_list_revisions'
        AND g.column_name IN ('tenant_id','legal_entity_id','list_id','origin','digest','revision',
          'event_kind','actor_user_id','occurred_at')) = 18
  ), wp18_expected AS (
    SELECT ARRAY(SELECT id FROM (
      SELECT current_user::regrole::oid AS id UNION ALL SELECT grantee FROM wp18_provisioned
    ) roles ORDER BY id) AS ids
  ), wp18_audience AS (
    SELECT count(*) = 2 AND bool_and(t.relowner = current_user::regrole)
      AND (SELECT count(*) = 2 AND bool_and(p.polpermissive AND
        ARRAY(SELECT id FROM unnest(p.polroles) id ORDER BY id) = expected.ids)
        FROM pg_catalog.pg_policy p CROSS JOIN wp18_expected expected
        WHERE p.polrelid = pg_catalog.to_regclass('public.membership_prior_paid_list_revisions')
          AND (p.polname, p.polcmd) IN (('wp18_revision_read','r'),('wp18_revision_approve','a')))
      AND NOT EXISTS (
        SELECT FROM wp18_provisioned v JOIN pg_catalog.pg_roles r ON r.oid = v.grantee
        CROSS JOIN pg_catalog.pg_database d WHERE d.datname = current_database()
        AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
          OR d.datdba = r.oid OR pg_catalog.has_database_privilege(r.oid,d.oid,'CREATE')
          OR pg_catalog.has_schema_privilege(r.oid,'public','CREATE')
          OR pg_catalog.has_parameter_privilege(r.oid,'session_replication_role','SET')
          OR EXISTS (SELECT FROM pg_catalog.pg_shdepend s WHERE s.refclassid = 'pg_authid'::regclass
            AND s.refobjid = r.oid AND s.deptype = 'o' AND s.dbid IN (0,d.oid))
          OR EXISTS (SELECT FROM pg_catalog.pg_auth_members m WHERE m.member = r.oid
            OR (m.roleid = r.oid AND NOT (m.member = current_user::regrole AND m.grantor = 10
              AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)))
          OR EXISTS (SELECT FROM pg_catalog.pg_default_acl def
            CROSS JOIN LATERAL pg_catalog.aclexplode(def.defaclacl) a
            WHERE def.defaclrole = current_user::regrole AND def.defaclnamespace IN (0,'public'::regnamespace)
              AND a.grantee IN (0,r.oid))
          OR EXISTS (SELECT FROM pg_catalog.pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) entry
            WHERE (s.setrole = r.oid AND NOT (s.setdatabase IN (0,d.oid) AND entry IN
              ('statement_timeout=15s','lock_timeout=5s','idle_in_transaction_session_timeout=15s')))
              OR (s.setrole = 0 AND s.setdatabase IN (0,d.oid)
                AND split_part(entry,'=',1) ~ '^(session_replication_role$|role$|app[.])'
                AND NOT (s.setdatabase = d.oid AND split_part(entry,'=',1) COLLATE "C" = 'app.settings.jwt_exp'))))
      ) AS valid FROM wp18_tables t
  )`;

// Only the successor pair may use the stable label. All other facts keep their literal role names.
export const wp18RevisionPolicy = `p.polrelid = pg_catalog.to_regclass('public.membership_prior_paid_list_revisions')
  AND p.polname IN ('wp18_revision_read','wp18_revision_approve')
  AND pg_catalog.to_regprocedure('${k1OfficeSignature}') IS NOT NULL`;

// A1 must still see every dependency, including foreign-database and unrecognised edges.
// Annotate only the complete local pair for a runtime with the provisioner's grant profile.
export const wp18RuntimeDependencies = `${wp18RevisionAudience}, revision_edges AS (
    SELECT s.dbid, s.refobjid, s.objid, p.polname, count(*) OVER (PARTITION BY s.refobjid) AS edges
    FROM pg_catalog.pg_shdepend s
    JOIN pg_catalog.pg_database db ON db.oid = s.dbid AND db.datname = current_database()
    JOIN pg_catalog.pg_policy p ON s.classid = 'pg_catalog.pg_policy'::regclass AND p.oid = s.objid
    JOIN wp18_provisioned v ON v.grantee = s.refobjid AND v.grantee = ANY(p.polroles)
    WHERE s.refclassid = 'pg_catalog.pg_authid'::regclass AND s.deptype = 'r' AND s.objsubid = 0
      AND ${wp18RevisionPolicy} AND (SELECT valid FROM wp18_audience)
  ), runtime_dependencies AS (
    SELECT d.*, e.polname FROM pg_catalog.pg_shdepend d
    LEFT JOIN revision_edges e ON e.edges = 2 AND e.dbid = d.dbid
      AND e.refobjid = d.refobjid AND e.objid = d.objid
      AND d.classid = 'pg_catalog.pg_policy'::regclass AND d.deptype = 'r' AND d.objsubid = 0
    WHERE d.refclassid = 'pg_catalog.pg_authid'::regclass
  )`;

type Catalog = {
  environment: keyof typeof k1PolicyAndPrivilegeShape.policies | null;
  policies: string | null;
  privileges: string;
  office?: boolean;
};

// The 0128 sign-in fence preserves the 0127 K1 catalog. Both journal anchors are checked separately.
function k1CatalogPins(catalog: Catalog, count: number) {
  if (catalog.office === true) {
    if (count === k1OfficeIdx + 1 || count === privacyRequestsAnchor.idx + 1)
      return k1PolicyAndPrivilegeShapeAfterOffice;
    // 0135 and 0136 leave the K1 catalog's relations and roles as in 0134.
    if (
      [privacyCopyAnchor, sponsorMailOutcomesAnchor, leadPaymentSaleAnchor].some(
        ({ idx }) => count === idx + 1
      )
    )
      return k1PolicyAndPrivilegeShapeAfterPrivacyCopy;
    // 0132 and 0133 leave the K1 catalog's relations and roles as in 0131.
    if (
      [privacyReadRightsAnchor, recipientProofAnchor, deliveryOutcomesAnchor].some(
        ({ idx }) => count === idx + 1
      )
    )
      return k1PolicyAndPrivilegeShapeAfterPrivacyRights;
    return undefined;
  }

  if (count === k1Anchor.idx + 1) {
    return {
      policies: k1PolicyAndPrivilegeShape.policiesAt0126,
      privileges: k1PolicyAndPrivilegeShape.privileges,
    };
  }
  if (count === wp18Anchor.idx + 1 || count === fenceAnchor.idx + 1)
    return k1PolicyAndPrivilegeShape;
  return undefined;
}

export function matchesK1Catalog(catalog: Catalog | undefined, count: number) {
  if (!catalog?.environment) return false;
  const pins = k1CatalogPins(catalog, count);
  return (
    pins !== undefined &&
    typeof catalog.policies === 'string' &&
    /^[0-9a-f]{32}$/u.test(catalog.policies) &&
    catalog.policies === pins.policies[catalog.environment] &&
    catalog.privileges === pins.privileges
  );
}

// The release reader and the isolated SQL proof execute the same catalog statement.
// No application connection or release session is passed out of either caller.
export const k1CatalogParameters = Object.freeze([expressionToken, k1OfficeSignature]);
export const k1CatalogSql = String.raw`
    WITH ${wp18RevisionAudience}, roles AS (
      SELECT oid, rolname::text AS name FROM pg_catalog.pg_roles
      -- From 0129 the Billing command owner also holds grants on K1 relations (round-2 blocker 5);
      -- before 0129 the role is absent and the 0126 shape is unchanged.
      WHERE rolname IN ('interdomestik_k1_role_owner', 'interdomestik_k1_role_call',
                        'interdomestik_k1_roster_call', 'interdomestik_k1_approval',
                        'interdomestik_office_billing_owner')
    ), relations AS (
      SELECT oid, relname::text AS name, relrowsecurity, relforcerowsecurity FROM pg_catalog.pg_class
      WHERE relnamespace = 'public'::regnamespace AND relname IN (
        'pilot_role_binding', 'pilot_role_delegations', 'pilot_role_receipts', 'pilot_role_roster_approvals',
        'audit_log', 'user', 'user_roles', 'session', 'tenants', 'branches',
        'tenant_settings', 'legal_entities', 'membership_import_lists', 'membership_import_rows',
        'membership_import_assignments', 'membership_prior_paid_list_revisions'
      )
    ), policy_definitions AS (
      -- Include the RLS posture even for a relation with no policies.
      SELECT jsonb_build_array(name, relrowsecurity, relforcerowsecurity)::text AS fact FROM relations
      UNION ALL
      SELECT jsonb_build_array(r.relname, p.polname, p.polcmd, p.polpermissive,
        CASE WHEN ${wp18RevisionPolicy} AND (SELECT valid FROM wp18_audience)
          THEN ARRAY['wp18-validated'] ELSE ARRAY(
          SELECT label FROM unnest(p.polroles) AS ids(role_id)
          CROSS JOIN LATERAL (SELECT CASE WHEN role_id = current_user::regrole THEN 'migration'
            WHEN role_id = 0 THEN 'PUBLIC' ELSE role_id::regrole::text END AS label) AS names
          ORDER BY label COLLATE "C"
        ) END, pg_catalog.regexp_replace(pg_catalog.pg_get_expr(p.polqual, p.polrelid),
          $1, '\1', 'g'),
        pg_catalog.regexp_replace(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid),
          $1, '\1', 'g'))::text AS fact
      FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class r ON r.oid = p.polrelid
      WHERE r.relnamespace = 'public'::regnamespace
        AND (r.oid IN (SELECT oid FROM relations) OR left(p.polname, 3) = 'k1_')
    ), effective_privileges AS (
      SELECT jsonb_build_array(role.name, 'public', privilege)::text AS fact
      FROM roles role CROSS JOIN unnest(ARRAY['USAGE', 'CREATE']) AS p(privilege)
      WHERE pg_catalog.has_schema_privilege(role.oid, 'public', p.privilege)
      UNION ALL
      SELECT jsonb_build_array(role.name, r.name, a.attname, privilege)::text AS fact
      FROM roles role CROSS JOIN relations r
      JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
      CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) AS p(privilege)
      WHERE pg_catalog.has_column_privilege(role.oid, r.oid, a.attnum, p.privilege)
      UNION ALL
      SELECT jsonb_build_array(role.name, r.name, privilege)::text
      FROM roles role CROSS JOIN relations r
      CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS p(privilege)
      WHERE CASE WHEN p.privilege = 'MAINTAIN' AND current_setting('server_version_num')::int < 170000
        THEN false ELSE pg_catalog.has_table_privilege(role.oid, r.oid, p.privilege) END
      UNION ALL
      SELECT jsonb_build_array(role.name, p.proname, pg_catalog.oidvectortypes(p.proargtypes))::text
      FROM roles role CROSS JOIN pg_catalog.pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 3) = 'k1_'
        AND pg_catalog.has_function_privilege(role.oid, p.oid, 'EXECUTE')
    )
    -- 0036 chooses its audience from the cluster roles. A partial pair has no approved pin.
    SELECT (SELECT CASE count(*) WHEN 0 THEN 'stock' WHEN 2 THEN 'supabaseShaped' END
      FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated')) AS environment,
      pg_catalog.to_regprocedure($2) IS NOT NULL AS office,
      (SELECT md5(string_agg(fact, E'\n' ORDER BY fact COLLATE "C")) FROM policy_definitions
        WHERE pg_catalog.to_regprocedure($2) IS NULL OR (SELECT valid FROM wp18_audience)) AS policies,
      (SELECT md5(string_agg(fact, E'\n' ORDER BY fact COLLATE "C")) FROM effective_privileges) AS privileges
  `;

export function queryK1PolicyAndPrivilegeShape(sql: MigrationExecutionSql) {
  return sql.unsafe<Catalog[]>(k1CatalogSql, [...k1CatalogParameters]);
}
