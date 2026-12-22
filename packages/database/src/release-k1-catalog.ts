import type { MigrationExecutionSql } from './migration-execution-contracts';
import { fenceAnchor, k1Anchor, k1PolicyAndPrivilegeShape, wp18Anchor } from './release-k1-pins';

// pg_get_expr emits standard SQL quoting. Copy quoted spans (including adjacent
// spans for doubled quotes) and whole identifier tokens via group 1. Only the
// unquoted public. qualifier matches without a capture and is removed.
const expressionToken = `public[.]|('[^']*'|"[^"]*"|[[:alnum:]_$]+)`;

type Catalog = {
  environment: keyof typeof k1PolicyAndPrivilegeShape.policies | null;
  policies: string;
  privileges: string;
};

// The 0128 sign-in fence preserves the 0127 K1 catalog. Both journal anchors are checked separately.
function k1CatalogPins(count: number) {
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
  const pins = k1CatalogPins(count);
  return (
    pins !== undefined &&
    /^[0-9a-f]{32}$/u.test(catalog.policies) &&
    catalog.policies === pins.policies[catalog.environment] &&
    catalog.privileges === pins.privileges
  );
}

export function queryK1PolicyAndPrivilegeShape(sql: MigrationExecutionSql) {
  return sql<Catalog[]>`
    WITH roles AS (
      SELECT oid, rolname::text AS name FROM pg_catalog.pg_roles
      WHERE rolname IN ('interdomestik_k1_role_owner', 'interdomestik_k1_role_call',
                        'interdomestik_k1_roster_call', 'interdomestik_k1_approval')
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
      SELECT jsonb_build_array(r.relname, p.polname, p.polcmd, p.polpermissive, ARRAY(
          SELECT label FROM unnest(p.polroles) AS ids(role_id)
          CROSS JOIN LATERAL (SELECT CASE WHEN role_id = current_user::regrole THEN 'migration'
            WHEN role_id = 0 THEN 'PUBLIC' ELSE role_id::regrole::text END AS label) AS names
          ORDER BY label COLLATE "C"
        ), pg_catalog.regexp_replace(pg_catalog.pg_get_expr(p.polqual, p.polrelid),
          ${expressionToken}, '\\1', 'g'),
        pg_catalog.regexp_replace(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid),
          ${expressionToken}, '\\1', 'g'))::text AS fact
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
      (SELECT md5(string_agg(fact, E'\\n' ORDER BY fact COLLATE "C")) FROM policy_definitions) AS policies,
      (SELECT md5(string_agg(fact, E'\\n' ORDER BY fact COLLATE "C")) FROM effective_privileges) AS privileges
  `;
}
