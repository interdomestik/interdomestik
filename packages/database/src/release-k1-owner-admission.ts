import type { MigrationExecutionSql } from './migration-execution-contracts';
import { matchesK1Catalog, queryK1PolicyAndPrivilegeShape } from './release-k1-catalog';
import {
  k1Anchor,
  wp18Anchor,
  fenceAnchor,
  k1OfficeIdx,
  k1OfficeRoutines,
  k1OfficeSignature,
  k1Routines,
  k1Triggers,
} from './release-k1-pins';
import { sha256, type JournalEntry } from './release-migration-journal';

const owner = 'interdomestik_k1_role_owner';
const inconsistent = 'PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT';
const bindingMismatch = 'K1_BINDING_MISMATCH';
const divergent = 'K1_EXPAND_SCHEMA_DIVERGENT';

export function checkK1OwnerAnchor(entries: readonly JournalEntry[]) {
  for (const anchor of [k1Anchor, wp18Anchor, fenceAnchor]) {
    if (entries.length <= anchor.idx) return;
    const entry = entries[anchor.idx];
    if (
      entry?.idx !== anchor.idx ||
      entry.tag !== anchor.tag ||
      entry.when !== anchor.when ||
      entry.hash !== anchor.hash
    )
      throw new Error(inconsistent);
  }
}

// Staff-intake PR 3 (0129) adds two K1-owned routines and replaces the roster body.
const admittedK1Routines = [...k1Routines, ...k1OfficeRoutines];

function expectedK1Routines(ledgerCount: number) {
  if (ledgerCount <= k1Anchor.idx) return 0;
  if (ledgerCount <= k1OfficeIdx) return k1Routines.length;
  return admittedK1Routines.length;
}

export function checkK1OwnerPrefix(count: number, ledgerCount: number) {
  if (count !== expectedK1Routines(ledgerCount)) throw new Error(inconsistent);
}

export async function verifyK1Ledger(
  sql: MigrationExecutionSql,
  identities: number,
  count: number,
  bindingSha256: string | undefined,
  readOnly: boolean
) {
  checkK1OwnerPrefix(identities, count);
  const predecessor = count <= k1Anchor.idx;
  if (predecessor) {
    if (bindingSha256 !== undefined) throw new Error(bindingMismatch);
    const [binding] = await sql<{ present: boolean }[]>`
      SELECT pg_catalog.to_regclass('public.pilot_role_binding') IS NOT NULL AS present
    `;
    if (binding.present === false) return;
  }
  // Serialize expand/contract with the owner's INSERT. Recovery uses a read-only snapshot.
  if (!readOnly) await sql`LOCK TABLE ONLY public.pilot_role_binding IN SHARE MODE`;
  if (predecessor) return verifyEmptyPredecessor(sql);
  await verifyK1ExpandShape(sql, count, bindingSha256);
}

async function verifyEmptyPredecessor(sql: MigrationExecutionSql) {
  // No 0126 release policy can be assumed here. A filtered view cannot prove emptiness.
  const [shape] = await sql<{ valid: boolean }[]>`
    SELECT c.relkind = 'r' AND c.relpersistence = 'p' AND NOT c.relispartition
      AND NOT pg_catalog.row_security_active(c.oid)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i
        WHERE i.inhrelid = c.oid OR i.inhparent = c.oid) AS valid
    FROM pg_catalog.pg_class c WHERE c.oid = 'public.pilot_role_binding'::regclass
  `;
  if (shape?.valid !== true) throw new Error(divergent);
  const [binding] = await sql<{ empty: boolean }[]>`
    SELECT NOT EXISTS (SELECT FROM ONLY public.pilot_role_binding) AS empty
  `;
  if (binding?.empty !== true) throw new Error(bindingMismatch);
}

export function queryK1OwnerAdmission(sql: MigrationExecutionSql) {
  return sql`
    WITH expected AS (
      SELECT * FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(admittedK1Routines)}::text::jsonb)
        AS spec(signature text, owner text, definition text, office_definition text, executors text[])
    ), office AS (
      SELECT pg_catalog.to_regprocedure(${k1OfficeSignature}) IS NOT NULL AS present
    ), capability AS (
      SELECT * FROM pg_catalog.pg_roles WHERE rolname = ${owner}
    ), routines AS (
      SELECT p.oid, p.proowner, p.prokind, p.proacl, p.prosupport, p.proleakproof,
        p.proowner = CASE WHEN expected.owner = 'migration' THEN current_user::regrole
                          ELSE expected.owner::regrole END AS owner_ok,
        CASE WHEN office.present THEN coalesce(expected.office_definition, expected.definition)
          ELSE expected.definition END = pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid))
          AS definition_ok,
        expected.executors
      FROM expected CROSS JOIN office
      JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(expected.signature)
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
    SELECT (SELECT count(*)::int FROM routines) AS k1_identity_count,
      (SELECT count(*)::int FROM routines r JOIN capability c ON r.proowner = c.oid
        WHERE r.owner_ok AND r.definition_ok) AS k1_foreign_count,
      EXISTS (SELECT * FROM owned EXCEPT ALL SELECT * FROM allowed_owned)
        OR EXISTS (SELECT * FROM allowed_owned EXCEPT ALL SELECT * FROM owned)
        OR EXISTS (SELECT FROM routines WHERE owner_ok IS NOT TRUE)
        AS k1_ownership_rejected,
      EXISTS (SELECT FROM capability c WHERE
        c.rolcanlogin OR c.rolinherit OR c.rolbypassrls OR c.rolsuper OR c.rolcreaterole
        OR c.rolcreatedb OR c.rolreplication OR pg_catalog.has_schema_privilege(c.oid, 'public', 'CREATE')
        OR EXISTS (SELECT FROM pg_catalog.pg_auth_members g WHERE g.member = c.oid)
        OR EXISTS (SELECT FROM pg_catalog.pg_auth_members g WHERE g.roleid = c.oid
          AND (g.member <> current_user::regrole OR g.grantor <> 10::oid
            OR NOT g.admin_option OR g.inherit_option OR g.set_option)))
        OR EXISTS (SELECT FROM generic_runtime r JOIN pg_catalog.pg_roles c
          ON c.rolname IN ('interdomestik_k1_role_owner', 'interdomestik_k1_role_call',
                           'interdomestik_k1_roster_call', 'interdomestik_k1_approval')
          WHERE pg_catalog.pg_has_role(r.oid, c.oid, 'USAGE') OR pg_catalog.pg_has_role(r.oid, c.oid, 'SET'))
        AS k1_role_rejected,
      EXISTS (SELECT FROM pg_catalog.pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 3) = 'k1_'
          AND NOT EXISTS (SELECT FROM routines r WHERE r.oid = p.oid))
      OR EXISTS (SELECT FROM routines WHERE definition_ok IS NOT TRUE OR prokind <> 'f'
        OR prosupport <> 0::oid OR proleakproof) AS k1_definition_rejected,
      EXISTS (
        SELECT FROM routines p WHERE p.executors IS DISTINCT FROM ARRAY(
          SELECT coalesce(r.rolname::text, 'PUBLIC')
          FROM pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) acl
          LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
          WHERE acl.grantee <> p.proowner ORDER BY 1
        ) OR EXISTS (SELECT FROM pg_catalog.aclexplode(p.proacl) acl
          WHERE acl.grantee <> p.proowner AND acl.is_grantable)
      ) OR EXISTS (SELECT FROM routines p CROSS JOIN generic_runtime r
        WHERE pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE')) AS k1_acl_rejected
  `;
}

async function verifyBinding(sql: MigrationExecutionSql, expected?: string) {
  // The exact release SELECT policy and absence of other policies are checked first.
  const rows = await sql<{ closed: boolean; tenant: string; branch: string }[]>`
    SELECT legacy_role_writers_closed AS closed, tenant_id AS tenant, branch_id AS branch
    FROM ONLY public.pilot_role_binding LIMIT 2
  `;
  if (expected === undefined && rows.length === 0) return;
  const [row] = rows;
  if (
    rows.length !== 1 ||
    row.closed !== true ||
    !row.tenant?.trim() ||
    !row.branch?.trim() ||
    sha256(JSON.stringify([true, row.tenant, row.branch])) !== expected
  )
    throw new Error(bindingMismatch);

  // A filtered topology cannot prove the absence of another branch or a multi-branch opt-in.
  const [topology] = await sql<{ valid: boolean }[]>`
    SELECT NOT pg_catalog.row_security_active('public.tenants'::regclass)
      AND NOT pg_catalog.row_security_active('public.branches'::regclass)
      AND NOT pg_catalog.row_security_active('public.tenant_settings'::regclass)
      AND EXISTS (SELECT FROM public.tenants WHERE id = ${row.tenant} AND is_active)
      AND (SELECT count(*) = 1 AND bool_and(id = ${row.branch})
        FROM public.branches WHERE tenant_id = ${row.tenant} AND is_active)
      AND NOT EXISTS (SELECT FROM public.tenant_settings WHERE tenant_id = ${row.tenant}
        AND category = 'branches' AND key = 'multi_branch' AND value->'enabled' = 'true'::jsonb)
      AS valid
  `;
  if (topology?.valid !== true) throw new Error(bindingMismatch);
}

export async function verifyK1ExpandShape(
  sql: MigrationExecutionSql,
  count: number,
  bindingSha256?: string
) {
  const [shape] = await sql<{ valid: boolean }[]>`
    WITH expected AS (
      SELECT * FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(k1Triggers)}::text::jsonb)
        AS spec(relation text, trigger text, definition text)
    ), protected_relations AS (
      SELECT * FROM pg_catalog.pg_class
      WHERE oid IN ('public.pilot_role_binding'::regclass, 'public.pilot_role_receipts'::regclass,
        'public.pilot_role_delegations'::regclass, 'public.pilot_role_roster_approvals'::regclass)
    ), measured AS (
      SELECT c.relname::text AS relation, t.tgname::text AS trigger,
        replace(pg_catalog.pg_get_triggerdef(t.oid), ' EXECUTE FUNCTION public.k1_', ' EXECUTE FUNCTION k1_')
          || ' enabled=' || t.tgenabled::text AS definition
      FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
      WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal
        AND (left(t.tgname, 3) = 'k1_' OR c.oid IN (SELECT oid FROM protected_relations))
    ), office AS (
      -- 0129 admits exactly two Billing policies and the Billing owner's column grants.
      SELECT pg_catalog.to_regprocedure(${k1OfficeSignature}) IS NOT NULL AS present,
        (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'interdomestik_office_billing_owner') AS role
    ), private_grants AS (
      SELECT relowner, relacl AS grants FROM protected_relations
      UNION ALL
      SELECT r.relowner, a.attacl FROM protected_relations r
      JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid WHERE a.attacl IS NOT NULL
    )
    SELECT NOT EXISTS (SELECT * FROM expected EXCEPT ALL SELECT * FROM measured)
      AND NOT EXISTS (SELECT * FROM measured EXCEPT ALL SELECT * FROM expected)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_policy p JOIN protected_relations r
        ON p.polrelid = r.oid CROSS JOIN office WHERE left(p.polname, 3) <> 'k1_'
          AND NOT (office.present AND (r.relname::text, p.polname::text) IN
            (('pilot_role_binding', 'office_binding_read'),
             ('pilot_role_roster_approvals', 'office_roster_issue'))))
      AND NOT EXISTS (SELECT FROM private_grants g CROSS JOIN LATERAL pg_catalog.aclexplode(g.grants) a
        CROSS JOIN office
        WHERE a.grantee <> g.relowner AND (a.is_grantable OR a.grantor <> g.relowner
          OR (a.grantee NOT IN ('interdomestik_k1_role_owner'::regrole, 'interdomestik_k1_approval'::regrole)
            AND NOT (office.present AND a.grantee = office.role))))
      AND (SELECT count(*) = 4 AND bool_and(relkind = 'r' AND relpersistence = 'p'
          AND NOT relispartition AND relrowsecurity AND relforcerowsecurity
          AND relowner = current_user::regrole) FROM protected_relations)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i JOIN protected_relations r
        ON i.inhrelid = r.oid OR i.inhparent = r.oid)
      AND (SELECT count(*) = 14 AND bool_and(c.convalidated AND NOT c.condeferrable)
        FROM pg_catalog.pg_constraint c JOIN protected_relations r ON r.oid = c.conrelid)
      AND EXISTS (SELECT FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.pilot_role_receipts'::regclass AND conname = 'pilot_role_receipts_pk'
          AND pg_catalog.pg_get_constraintdef(oid) = 'PRIMARY KEY (tenant_id, actor_id, operation_key)')
      AND EXISTS (SELECT FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.pilot_role_roster_approvals'::regclass AND conname = 'pilot_role_roster_row_uq'
          AND pg_catalog.pg_get_constraintdef(oid) = 'UNIQUE (tenant_id, roster_id)')
      AND NOT pg_catalog.has_column_privilege(${owner}, 'public."session"', 'token', 'SELECT')
      AND pg_catalog.has_column_privilege(${owner}, 'public."session"', 'userId', 'SELECT')
      AS valid
  `;
  if (shape?.valid !== true) throw new Error(divergent);
  const [catalog] = await queryK1PolicyAndPrivilegeShape(sql);
  if (!matchesK1Catalog(catalog, count)) throw new Error(divergent);
  await verifyBinding(sql, bindingSha256);
}
