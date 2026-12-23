import { randomBytes } from 'node:crypto';
import { require as loadTs } from 'tsx/cjs/api';
import { PG_VERSION, ROLE, requireA1, verifyLedger } from './a1-staging-authority.mjs';

// U2-e staging enrolment privilege proof: what the restricted runtime role holds on the enrolled
// marker, the migration ledger and everything else in the ledger schema, read inside the enrolment
// transaction before commit. Grant options, column grants and MAINTAIN (PostgreSQL 17) included.

/** Grants other than the owner's on the marker objects; nothing but the two reads may exist. */
export async function markerAcl(tx) {
  const [acl] = await tx`
    WITH ns AS (SELECT oid, nspowner, nspacl FROM pg_catalog.pg_namespace WHERE nspname = 'runtime_attestation'),
      tbl AS (SELECT c.* FROM pg_catalog.pg_class c, ns
        WHERE c.relnamespace = ns.oid AND c.relname = 'backend_marker')
    SELECT
      (SELECT pg_catalog.string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END
        || ':' || a.privilege_type || ':' || a.is_grantable, ',')
        FROM ns, pg_catalog.aclexplode(ns.nspacl) a WHERE a.grantee <> ns.nspowner) AS schema,
      (SELECT pg_catalog.string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END
        || ':' || a.privilege_type || ':' || a.is_grantable, ',')
        FROM tbl, pg_catalog.aclexplode(tbl.relacl) a WHERE a.grantee <> tbl.relowner) AS "table",
      (SELECT count(*) FROM pg_catalog.pg_attribute x, tbl WHERE x.attrelid = tbl.oid AND x.attacl IS NOT NULL)::int
        AS "columnAcls",
      EXISTS (SELECT 1 FROM ns, pg_catalog.aclexplode(ns.nspacl) a WHERE a.grantor <> ns.nspowner)
        OR EXISTS (SELECT 1 FROM tbl, pg_catalog.aclexplode(tbl.relacl) a WHERE a.grantor <> tbl.relowner)
        AS "nonOwnerGrantor",
      EXISTS (SELECT 1 FROM tbl WHERE relrowsecurity OR relforcerowsecurity OR relispartition
        OR relpersistence <> 'p' OR reloptions IS NOT NULL)
        OR EXISTS (SELECT 1 FROM tbl, pg_catalog.pg_constraint c WHERE c.conrelid = tbl.oid
          AND (NOT c.convalidated OR c.condeferrable))
        OR EXISTS (SELECT 1 FROM tbl, pg_catalog.pg_attrdef d WHERE d.adrelid = tbl.oid)
        OR EXISTS (SELECT 1 FROM tbl, pg_catalog.pg_inherits i WHERE tbl.oid IN (i.inhrelid,i.inhparent))
        AS "noncanonicalTable"`;
  return acl;
}

export async function privilegeMatrix(tx, role) {
  const [m] = await tx`
    WITH r AS (SELECT ${role}::pg_catalog.name AS n,
        (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = ${role}) AS oid,
        pg_catalog.current_setting('server_version_num')::int >= 170000 AS maintain),
      l AS (SELECT 'drizzle.__drizzle_migrations'::pg_catalog.regclass AS oid),
      k AS (SELECT 'runtime_attestation.backend_marker'::pg_catalog.regclass AS oid)
    SELECT
      pg_catalog.has_schema_privilege(r.n, 'drizzle', 'USAGE') AS "ledgerSchemaUsage",
      pg_catalog.has_schema_privilege(r.n, 'drizzle', 'CREATE') AS "ledgerSchemaCreate",
      pg_catalog.has_schema_privilege(r.n, 'drizzle', 'USAGE WITH GRANT OPTION,CREATE WITH GRANT OPTION')
        AS "ledgerSchemaGrantOption",
      pg_catalog.has_table_privilege(r.n, l.oid, 'SELECT') AS "ledgerSelect",
      pg_catalog.has_table_privilege(r.n, l.oid, 'SELECT WITH GRANT OPTION') AS "ledgerGrantOption",
      pg_catalog.has_table_privilege(r.n, l.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS "ledgerWrite",
      CASE WHEN r.maintain THEN pg_catalog.has_table_privilege(r.n, l.oid, 'MAINTAIN') ELSE false END
        AS "ledgerMaintain",
      pg_catalog.has_any_column_privilege(r.n, l.oid, 'INSERT,UPDATE,REFERENCES') AS "ledgerColumnWrite",
      pg_catalog.has_any_column_privilege(r.n, l.oid,
        'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION')
        AS "ledgerColumnGrantOption",
      (SELECT pg_catalog.string_agg(a.privilege_type || ':' || a.is_grantable, ',' ORDER BY a.privilege_type)
        FROM pg_catalog.pg_namespace n, pg_catalog.aclexplode(n.nspacl) a
        WHERE n.nspname = 'drizzle' AND a.grantee = r.oid) AS "ledgerSchemaRoleAcl",
      (SELECT pg_catalog.string_agg(a.privilege_type || ':' || a.is_grantable, ',' ORDER BY a.privilege_type)
        FROM pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a
        WHERE c.oid = l.oid AND a.grantee = r.oid) AS "ledgerRoleAcl",
      (SELECT count(*) FROM pg_catalog.pg_attribute x, pg_catalog.aclexplode(x.attacl) a
        WHERE x.attrelid = l.oid AND a.grantee IN (r.oid, 0))::int AS "ledgerColumnAcls",
      pg_catalog.has_schema_privilege(r.n, 'runtime_attestation', 'USAGE') AS "markerSchemaUsage",
      pg_catalog.has_schema_privilege(r.n, 'runtime_attestation', 'CREATE') AS "markerSchemaCreate",
      pg_catalog.has_schema_privilege(r.n, 'runtime_attestation',
        'USAGE WITH GRANT OPTION,CREATE WITH GRANT OPTION') AS "markerSchemaGrantOption",
      pg_catalog.has_table_privilege(r.n, k.oid, 'SELECT') AS "markerSelect",
      pg_catalog.has_table_privilege(r.n, k.oid, 'SELECT WITH GRANT OPTION') AS "markerGrantOption",
      pg_catalog.has_table_privilege(r.n, k.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS "markerWrite",
      CASE WHEN r.maintain THEN pg_catalog.has_table_privilege(r.n, k.oid, 'MAINTAIN') ELSE false END
        AS "markerMaintain",
      pg_catalog.has_any_column_privilege(r.n, k.oid, 'INSERT,UPDATE,REFERENCES') AS "markerColumnWrite",
      pg_catalog.has_any_column_privilege(r.n, k.oid,
        'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION')
        AS "markerColumnGrantOption",
      (SELECT count(*) FROM pg_catalog.pg_class c WHERE c.relnamespace = 'drizzle'::pg_catalog.regnamespace
        AND CASE WHEN c.relkind = 'S' THEN pg_catalog.has_sequence_privilege(r.n, c.oid, 'USAGE,SELECT,UPDATE')
          ELSE false END)::int
        AS "sequenceAccess",
      (SELECT count(*) FROM pg_catalog.pg_class c WHERE c.relnamespace = 'drizzle'::pg_catalog.regnamespace
        AND c.oid <> l.oid
        AND CASE WHEN c.relkind IN ('r', 'v', 'm', 'f', 'p')
          THEN pg_catalog.has_table_privilege(r.n, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR pg_catalog.has_any_column_privilege(r.n, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
            OR (r.maintain AND pg_catalog.has_table_privilege(r.n, c.oid, 'MAINTAIN'))
          ELSE false END)::int
        AS "otherRelationAccess",
      (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'drizzle'::pg_catalog.regnamespace
        AND pg_catalog.has_function_privilege(r.n, p.oid, 'EXECUTE'))::int AS "functionAccess"
    FROM r, l, k`;
  return m;
}

/** The only privileges the runtime role may hold on the enrolled objects and the ledger schema. */
export const EXPECTED_MATRIX = Object.freeze({
  ledgerSchemaUsage: true,
  ledgerSchemaCreate: false,
  ledgerSchemaGrantOption: false,
  ledgerSelect: true,
  ledgerGrantOption: false,
  ledgerWrite: false,
  ledgerMaintain: false,
  ledgerColumnWrite: false,
  ledgerColumnGrantOption: false,
  ledgerSchemaRoleAcl: 'USAGE:false',
  ledgerRoleAcl: 'SELECT:false',
  ledgerColumnAcls: 0,
  markerSchemaUsage: true,
  markerSchemaCreate: false,
  markerSchemaGrantOption: false,
  markerSelect: true,
  markerGrantOption: false,
  markerWrite: false,
  markerMaintain: false,
  markerColumnWrite: false,
  markerColumnGrantOption: false,
  sequenceAccess: 0,
  otherRelationAccess: 0,
  functionAccess: 0,
});

/** The journal function verifies its application ACL. Seal its actual grantor-specific post-state. */
export async function a1RuntimeAuthority(tx, role) {
  if (role !== ROLE) return null;
  const [runtime] = await tx`
    SELECT r.oid::text AS oid,
      r.rolcanlogin AND NOT r.rolinherit AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication
        AND r.rolconnlimit = -1 AND r.rolvaliduntil IS NULL
        AND NOT pg_catalog.has_database_privilege(r.oid, current_database(), 'CREATE')
        AND NOT pg_catalog.has_schema_privilege(r.oid, 'public', 'CREATE')
        AND NOT pg_catalog.has_parameter_privilege(r.oid, 'session_replication_role', 'SET')
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_db_role_setting s WHERE s.setrole = r.oid)
        AND (SELECT count(*) = 1 AND bool_and(m.roleid = r.oid AND m.member = current_user::regrole
          AND m.grantor = 10 AND m.admin_option AND NOT m.set_option AND NOT m.inherit_option)
          FROM pg_catalog.pg_auth_members m WHERE r.oid IN (m.member, m.roleid, m.grantor)) AS allowed
    FROM pg_catalog.pg_roles r WHERE r.rolname = ${role}`;
  if (runtime?.allowed !== true) return null;
  const { wp18RuntimeDependencies } = loadTs(
    '../../../packages/database/src/release-k1-catalog.ts',
    import.meta.url
  );
  const dependencies = await tx`
    WITH ${tx.unsafe(wp18RuntimeDependencies)}
    SELECT d.classid::text, d.objid::text, d.objsubid AS column,
      CASE WHEN d.polname IS NOT NULL THEN 'public' ELSE n.nspname::text END AS schema,
      d.dbid = db.oid AND ((d.deptype = 'a' AND g.safe) OR d.polname IS NOT NULL) AS safe,
      d.polname AS policy, g.acl
    FROM runtime_dependencies d
    JOIN pg_catalog.pg_database db ON db.datname = current_database()
    LEFT JOIN pg_catalog.pg_class c ON d.classid = 'pg_class'::regclass AND c.oid = d.objid
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = d.objsubid
    LEFT JOIN pg_catalog.pg_proc p ON d.classid = 'pg_proc'::regclass AND p.oid = d.objid
    LEFT JOIN pg_catalog.pg_namespace n ON n.oid = coalesce(c.relnamespace, p.pronamespace,
      CASE WHEN d.classid = 'pg_namespace'::regclass THEN d.objid END)
    CROSS JOIN LATERAL (
      SELECT count(*) > 0 AND bool_and(e.grantee = ${runtime.oid}::oid
        AND NOT e.is_grantable AND (e.grantor = current_user::regrole
        OR (n.nspname = 'public' AND d.classid = 'pg_namespace'::regclass
          AND e.grantor = 'pg_database_owner'::regrole AND e.privilege_type = 'USAGE'))) AS safe,
        jsonb_agg(to_jsonb(e) ORDER BY e.grantor,e.grantee,e.privilege_type) AS acl
      FROM pg_catalog.aclexplode(CASE WHEN d.objsubid = 0 THEN coalesce(c.relacl,p.proacl,
        CASE WHEN d.classid = 'pg_namespace'::regclass THEN n.nspacl END) ELSE a.attacl END) e
      WHERE ${runtime.oid}::oid IN (e.grantee,e.grantor)
    ) g
    WHERE d.refobjid = ${runtime.oid}::oid
    ORDER BY d.dbid,d.classid,d.objid,d.objsubid,d.deptype`;
  requireA1(
    dependencies.filter(d => d.policy !== null).length === 2 &&
      dependencies.every(
        d => d.safe === true && ['public', 'drizzle', 'runtime_attestation'].includes(d.schema)
      ),
    'A1_RUNTIME_ACL_REFUSED'
  );
  const application = dependencies.filter(d => d.schema === 'public');
  if (!application.length) return null;
  return { oid: runtime.oid, application, enrollment: dependencies.length - application.length };
}

export async function proveRestricted(tx, restricted, target, pid, inputs, entries, enrolled) {
  const key = randomBytes(8);
  const first = key.readInt32BE(0);
  const second = key.readInt32BE(4);
  const [{ locked }] = await tx`SELECT pg_catalog.pg_try_advisory_xact_lock(${first}::int,
    ${second}::int) AS locked`;
  requireA1(locked, 'A1_SESSION_PROOF_REFUSED');
  await restricted(client =>
    client.begin('read only', async runtime => {
      const [state] = await runtime`
      SELECT session_user = ${ROLE} AND current_user = session_user
        AND current_database() = ${target.database}
        AND NOT pg_catalog.pg_is_in_recovery() AND pg_catalog.inet_client_addr() IS NOT NULL
        AND pg_catalog.current_setting('row_security') = 'on'
        AND pg_catalog.current_setting('session_replication_role') = 'origin'
        AND pg_catalog.current_setting('server_version_num')::int = ${PG_VERSION}
        AND coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()),false) = ${Boolean(target.ssl)}
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_locks l WHERE l.locktype = 'advisory'
          AND l.pid = ${pid} AND l.database = ${target.databaseOid}::oid
          AND l.classid::bigint = (${first}::bigint & 4294967295)
          AND l.objid::bigint = (${second}::bigint & 4294967295)
          AND l.objsubid = 2 AND l.mode = 'ExclusiveLock' AND l.granted) AS allowed`;
      requireA1(state?.allowed, 'A1_SESSION_PROOF_REFUSED');
      if (enrolled) {
        const markers = await runtime`SELECT marker FROM runtime_attestation.backend_marker`;
        requireA1(
          markers.length === 1 && markers[0].marker === inputs.marker,
          'A1_READBACK_MARKER_REFUSED'
        );
        await verifyLedger(runtime, entries);
      }
    })
  );
}
