import { resolveLedgerOwner, type LedgerOwner } from '../migration-ledger-catalog';
import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { wp08OwnerRole } from '../release-wp08-owner-pins';
import { refuse, runtimeRole } from './contract';

const k1ReplayRoles = [
  'interdomestik_k1_role_owner',
  'interdomestik_k1_role_call',
  'interdomestik_k1_roster_call',
  'interdomestik_k1_approval',
];

export async function readResetCatalog(
  sql: Session,
  managed: boolean,
  afterReplay = false,
  owner?: LedgerOwner
) {
  const oid = afterReplay && owner ? await resolveLedgerOwner(sql, owner) : null;
  // Check the 0126 delta in the same catalog snapshot that omits it from the preserved digest.
  const allowK1Delta = !managed && afterReplay;
  // The WP08 role is created by replay. requireFreshCapabilityRole checks its sole ADMIN edge
  // against the pinned executor in the same post-state snapshot for independent readback.
  const [row] = await sql<{ digest: string; k1_valid: boolean }[]>`
    WITH namespaces AS (
      SELECT n.* FROM pg_catalog.pg_namespace n
      WHERE CASE WHEN ${managed} THEN nspname IN ('public','drizzle')
        ELSE nspname <> 'drizzle' AND nspname <> 'information_schema' AND nspname !~ '^pg_' END
    ), relations AS (
      SELECT c.* FROM pg_catalog.pg_class c JOIN namespaces n ON n.oid=c.relnamespace
      WHERE ${managed} OR n.nspname <> 'public'
    ), routines AS (
      SELECT p.* FROM pg_catalog.pg_proc p JOIN namespaces n ON n.oid=p.pronamespace
      WHERE ${managed} OR n.nspname <> 'public'
    ), types AS (
      SELECT t.* FROM pg_catalog.pg_type t JOIN namespaces n ON n.oid=t.typnamespace
      WHERE ${managed} OR n.nspname <> 'public'
    ), skipped_roles AS (
      SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN (${runtimeRole},${wp08OwnerRole})
    ), k1_roles AS (
      SELECT r.* FROM pg_catalog.pg_roles r WHERE ${allowK1Delta} AND r.rolname IN ${sql(k1ReplayRoles)}
    ), k1_posture AS (
      SELECT count(*) = ${k1ReplayRoles.length} AND bool_and(
        NOT (r.rolcanlogin OR r.rolinherit OR r.rolbypassrls OR r.rolsuper
          OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
        AND r.rolconnlimit = -1 AND r.rolvaliduntil IS NULL AND r.rolconfig IS NULL
        AND (SELECT count(*) = 1 AND bool_and(m.roleid = r.oid AND m.member = coalesce(${oid}::oid,current_user::regrole::oid)
          AND m.grantor = 10::oid AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)
          FROM pg_catalog.pg_auth_members m WHERE r.oid IN (m.roleid,m.member,m.grantor))
        AND (SELECT count(*) = 1 AND bool_and(n.nspname = 'public' AND a.grantee = r.oid
          AND a.grantor = n.nspowner AND a.privilege_type = 'USAGE' AND NOT a.is_grantable)
          FROM pg_catalog.pg_namespace n CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a
          WHERE r.oid IN (a.grantee,a.grantor))
      ) AS valid FROM k1_roles r
    ), projection AS (
      SELECT 'namespace' AS kind, n.oid::text AS id,
        (to_jsonb(n) - 'nspacl') || jsonb_build_object('acl',(
          SELECT jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type)
          FROM pg_catalog.aclexplode(n.nspacl) a WHERE ${managed} OR n.nspname <> 'public'
            OR (a.grantee NOT IN (SELECT oid FROM skipped_roles)
              AND a.grantee NOT IN (SELECT oid FROM k1_roles))
        )) AS value FROM namespaces n
      UNION ALL
      SELECT 'relation',c.oid::text,to_jsonb(c) -
        ARRAY['relpages','reltuples','relallvisible','relallfrozen','relfrozenxid','relminmxid']
        FROM relations c
      UNION ALL SELECT 'column',a.attrelid::text||'/'||a.attnum,to_jsonb(a)
        FROM pg_catalog.pg_attribute a JOIN relations c ON c.oid=a.attrelid
      UNION ALL SELECT 'index',i.indexrelid::text,to_jsonb(i)
        FROM pg_catalog.pg_index i JOIN relations c ON c.oid=i.indrelid
      UNION ALL SELECT 'sequence',s.seqrelid::text,to_jsonb(s)
        FROM pg_catalog.pg_sequence s JOIN relations c ON c.oid=s.seqrelid
      UNION ALL SELECT 'constraint',k.oid::text,to_jsonb(k)
        FROM pg_catalog.pg_constraint k JOIN namespaces n ON n.oid=k.connamespace
        WHERE ${managed} OR n.nspname <> 'public'
      UNION ALL SELECT 'default',d.oid::text,to_jsonb(d)
        FROM pg_catalog.pg_attrdef d JOIN relations c ON c.oid=d.adrelid
      UNION ALL SELECT 'policy',p.oid::text,to_jsonb(p)
        FROM pg_catalog.pg_policy p JOIN relations c ON c.oid=p.polrelid
      UNION ALL SELECT 'rewrite',r.oid::text,to_jsonb(r)
        FROM pg_catalog.pg_rewrite r JOIN relations c ON c.oid=r.ev_class
      UNION ALL SELECT 'trigger',t.oid::text,to_jsonb(t)
        FROM pg_catalog.pg_trigger t JOIN relations c ON c.oid=t.tgrelid
        WHERE ${managed} OR NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_constraint k WHERE k.oid=t.tgconstraint
            AND k.connamespace='public'::regnamespace)
      UNION ALL SELECT 'routine',p.oid::text,to_jsonb(p) FROM routines p
      UNION ALL SELECT 'type',t.oid::text,to_jsonb(t) FROM types t
      UNION ALL SELECT 'enum',e.oid::text,to_jsonb(e)
        FROM pg_catalog.pg_enum e JOIN types t ON t.oid=e.enumtypid
      UNION ALL SELECT 'default acl',a.oid::text,to_jsonb(a) FROM pg_catalog.pg_default_acl a
        LEFT JOIN namespaces n ON n.oid=a.defaclnamespace
        WHERE n.oid IS NOT NULL OR a.defaclnamespace = 0
      UNION ALL SELECT 'extension',e.oid::text,to_jsonb(e) FROM pg_catalog.pg_extension e
        WHERE NOT ${managed}
      UNION ALL SELECT 'role',r.oid::text,to_jsonb(r)-'rolpassword' FROM pg_catalog.pg_roles r
        WHERE NOT ${managed} AND r.oid NOT IN (SELECT oid FROM skipped_roles)
          AND r.oid NOT IN (SELECT oid FROM k1_roles)
      UNION ALL SELECT 'membership',m.oid::text,to_jsonb(m) FROM pg_catalog.pg_auth_members m
        WHERE NOT ${managed} AND NOT EXISTS (SELECT 1 FROM skipped_roles s
          WHERE s.oid IN (m.roleid,m.member,m.grantor))
          AND m.roleid NOT IN (SELECT oid FROM k1_roles)
      UNION ALL SELECT 'database',d.oid::text,to_jsonb(d)-ARRAY['datfrozenxid','datminmxid']
        FROM pg_catalog.pg_database d WHERE NOT ${managed} AND d.datname=current_database()
      UNION ALL SELECT 'database settings',s.setdatabase::text||'/'||s.setrole,to_jsonb(s)
        FROM pg_catalog.pg_db_role_setting s
        WHERE NOT ${managed} AND (s.setdatabase=0 OR s.setdatabase=(
          SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()))
    )
    SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      coalesce(jsonb_agg(jsonb_build_array(kind,id,value)
        ORDER BY kind COLLATE "C",id COLLATE "C"),'[]')::text,'UTF8')),'hex') AS digest,
      NOT ${allowK1Delta} OR (SELECT valid FROM k1_posture) AS k1_valid
    FROM projection`;
  if (!row) refuse('CATALOG_DRIFT');
  if (row.k1_valid !== true) refuse('PRESERVATION_DRIFT');
  return row.digest;
}

export async function requireReplayedSchemaGrant(sql: Session) {
  const [row] = await sql<{ allowed: boolean }[]>`
    SELECT count(*) = 1 AND bool_and(a.grantor = n.nspowner
      AND a.privilege_type = 'USAGE' AND NOT a.is_grantable) AS allowed
    FROM pg_catalog.pg_namespace n CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a
    WHERE n.nspname = 'public' AND a.grantee = ${wp08OwnerRole}::regrole`;
  if (row?.allowed !== true) refuse('PRESERVATION_DRIFT');
}
