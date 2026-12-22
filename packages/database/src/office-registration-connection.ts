import postgres from 'postgres';

export type OfficeRegistrationTransaction = postgres.TransactionSql;
let officeRegistrationPool: Readonly<{ url: string; sql: postgres.Sql }> | undefined;

function beginOfficeRegistration<T>(work: (tx: OfficeRegistrationTransaction) => Promise<T>) {
  const connection = process.env.OFFICE_REGISTRATION_DATABASE_URL;
  if (!connection) return undefined;
  if (officeRegistrationPool?.url !== connection) {
    void officeRegistrationPool?.sql.end({ timeout: 1 });
    officeRegistrationPool = {
      url: connection,
      sql: postgres(connection, {
        max: 1,
        prepare: false,
        debug: false,
        connect_timeout: 5,
        idle_timeout: 15,
        ssl: process.env.NODE_ENV === 'production' ? 'require' : undefined,
      }),
    };
  }
  // postgres.js types begin() as UnwrapPromiseArray<T>; office work returns plain values.
  return officeRegistrationPool.sql.begin(work) as Promise<T>;
}

export type OfficeCapability = 'interdomestik_office_call' | 'interdomestik_office_scope_issuer';
export type OfficePostureRow = Readonly<{ cluster?: string | null; allowed?: boolean | null }>;
/** Runs one catalog query on the transaction's own backend; `expected` is its only parameter. */
export type OfficePostureQuery = (
  text: string,
  expected?: string
) => PromiseLike<readonly OfficePostureRow[]>;
/** Relation, column (null for the relation itself), grantee, privilege, grant option. */
type OfficeGrant = readonly [string, string | null, string, string, boolean];

// Every routine a capability needs, as regprocedure text under the fixed search path.
const officeCommands: Readonly<Record<OfficeCapability, readonly string[]>> = {
  interdomestik_office_call: [
    'public.office_registration_execute(text,text,text,uuid,text,jsonb)',
    'public.office_registration_preview(text,text,text,jsonb)',
    'public.office_registration_receipt(text,text,text,uuid,text,jsonb)',
    'public.office_registration_binding(text,text,text,uuid)',
  ],
  interdomestik_office_scope_issuer: [
    'public.office_scope_issue(uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,text,timestamp with time zone)',
    'public.office_scope_revoke(uuid,text,text)',
    'public.office_operator_baseline(text,text,text)',
  ],
};

// No office login holds a privilege on a relation or column in this image.
const officeGrants: Readonly<Record<OfficeCapability, readonly OfficeGrant[]>> = {
  interdomestik_office_call: [],
  interdomestik_office_scope_issuer: [],
};

/**
 * The other `public` routines each login can call (PUBLIC defaults and extensions), measured
 * natively and reviewed per `major/shape/capability`. A cell without a measured list has no
 * profile, so its login stays closed. Never fill a cell by hand or from a running database.
 */
const officeAdditionalRoutines: Readonly<Record<string, readonly string[] | undefined>> = {
  '16/stock/interdomestik_office_call': undefined,
  '16/stock/interdomestik_office_scope_issuer': undefined,
  '16/supabaseShaped/interdomestik_office_call': undefined,
  '16/supabaseShaped/interdomestik_office_scope_issuer': undefined,
  '17/stock/interdomestik_office_call': undefined,
  '17/stock/interdomestik_office_scope_issuer': undefined,
  '17/supabaseShaped/interdomestik_office_call': undefined,
  '17/supabaseShaped/interdomestik_office_scope_issuer': undefined,
};

// Server major and shape. 0036 takes its audience from both provider roles; a partial pair is null.
const officeClusterSql = `
  SELECT (current_setting('server_version_num')::int / 10000)::text || '/' ||
    CASE count(*) WHEN 0 THEN 'stock' WHEN 2 THEN 'supabaseShaped' END AS cluster
  FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated')`;

// ACL entries are read from the catalog, not probed by privilege name, so an unlisted privilege
// (TRUNCATE, or MAINTAIN on 17) or another grantee is a difference. Runs with pg_catalog, pg_temp.
export const officePostureSql = `
  WITH expected AS (SELECT $1::text::jsonb AS profile),
  login AS (
    SELECT l.oid AS login, c.oid AS capability, c.rolname::text AS capability_name, e.profile,
      l.rolcanlogin AND NOT c.rolcanlogin AND NOT c.rolinherit AND NOT (l.rolsuper OR l.rolbypassrls
        OR l.rolcreaterole OR l.rolcreatedb OR l.rolreplication OR c.rolsuper OR c.rolbypassrls
        OR c.rolcreaterole OR c.rolcreatedb OR c.rolreplication) AS plain
    FROM expected e JOIN pg_catalog.pg_roles l ON l.rolname = current_user
    JOIN pg_catalog.pg_roles c ON c.rolname = e.profile->>'capability'
  ), relation AS (
    SELECT c.oid, c.relname, c.relowner, c.relacl FROM pg_catalog.pg_class c
    WHERE c.relnamespace = 'public'::regnamespace
  ), acl AS (
    SELECT r.relname, NULL::name AS attname, r.relacl AS entries FROM relation r
    UNION ALL
    SELECT r.relname, a.attname, a.attacl FROM relation r
    JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid AND NOT a.attisdropped
  ), granted AS (
    SELECT jsonb_build_array(a.relname, a.attname, CASE x.grantee WHEN 0 THEN 'PUBLIC'
        WHEN l.capability THEN l.capability_name ELSE 'login' END, x.privilege_type, x.is_grantable)::text AS fact
    FROM login l CROSS JOIN acl a CROSS JOIN LATERAL pg_catalog.aclexplode(a.entries) x
    WHERE x.grantee IN (0, l.login, l.capability)
  ), routine AS (
    SELECT p.oid, p.proowner, p.oid::regprocedure::text AS signature
    FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'public'::regnamespace
  )
  SELECT current_user = session_user AND current_setting('row_security') = 'on' AND l.plain
    AND (${officeClusterSql}) = l.profile->>'cluster'
    AND EXISTS (SELECT FROM pg_catalog.pg_auth_members m
      WHERE (m.member, m.roleid) = (l.login, l.capability) AND m.inherit_option)
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members m WHERE m.member = l.capability
      OR (m.member = l.login AND (m.roleid <> l.capability OR m.admin_option)))
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_database d
      WHERE d.datname = current_database() AND d.datdba IN (l.login, l.capability))
    AND NOT EXISTS (SELECT FROM relation r WHERE r.relowner IN (l.login, l.capability))
    AND NOT EXISTS (SELECT FROM routine r WHERE r.proowner IN (l.login, l.capability)
      OR has_function_privilege(l.login, r.oid, 'EXECUTE WITH GRANT OPTION'))
    AND has_schema_privilege(l.login, 'public', 'USAGE')
    AND NOT has_schema_privilege(l.login, 'public', 'CREATE')
    AND (SELECT array_agg(g.fact ORDER BY g.fact COLLATE "C") FROM granted g) IS NOT DISTINCT FROM
      (SELECT array_agg(g::text ORDER BY g::text COLLATE "C")
        FROM jsonb_array_elements(l.profile->'grants') g)
    AND (SELECT array_agg(r.signature ORDER BY r.signature COLLATE "C") FROM routine r
        WHERE has_function_privilege(l.login, r.oid, 'EXECUTE')) IS NOT DISTINCT FROM
      (SELECT array_agg(s ORDER BY s COLLATE "C")
        FROM jsonb_array_elements_text(l.profile->'routines') s) AS allowed
  FROM login l`;

/** The reviewed profile of one capability on one cluster; undefined when none was measured. */
export function officePostureProfile(
  cluster: string | null | undefined,
  capability: OfficeCapability
): string | undefined {
  const additional = officeAdditionalRoutines[`${cluster}/${capability}`];
  if (!additional) return undefined;
  const routines = [...officeCommands[capability], ...additional];
  return JSON.stringify({ cluster, capability, routines, grants: officeGrants[capability] });
}

/** Compares the login behind `query` with its one selected profile; never falls back to another. */
export async function readOfficePosture(
  query: OfficePostureQuery,
  capability: OfficeCapability
): Promise<OfficePostureRow | undefined> {
  const [selected] = await query(officeClusterSql);
  const expected = officePostureProfile(selected?.cluster, capability);
  return expected === undefined ? undefined : (await query(officePostureSql, expected))[0];
}

/** Closes the dedicated pool (tests and shutdown). */
export async function closeOfficeRegistrationPool() {
  const pool = officeRegistrationPool;
  officeRegistrationPool = undefined;
  await pool?.sql.end({ timeout: 1 });
}

/**
 * One short Read Committed Billing transaction on the dedicated office login. The login's complete
 * reach into the public schema must equal the reviewed profile; anything else closes the command
 * (undefined) before a routine runs.
 */
export async function withOfficeRegistrationConnection<T>(
  readOnly: boolean,
  work: (tx: OfficeRegistrationTransaction) => Promise<T>
): Promise<T | undefined> {
  return beginOfficeRegistration(async tx => {
    await tx`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`;
    if (readOnly) await tx`SET TRANSACTION READ ONLY`;
    await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
    await tx`SET LOCAL statement_timeout = '8s'`;
    await tx`SET LOCAL lock_timeout = '2s'`;
    await tx`SET LOCAL idle_in_transaction_session_timeout = '10s'`;
    await tx`SET LOCAL synchronous_commit = on`;
    const posture = await readOfficePosture(
      (text, expected) =>
        tx.unsafe<OfficePostureRow[]>(text, expected === undefined ? [] : [expected]),
      'interdomestik_office_call'
    );
    if (posture?.allowed !== true) return undefined;
    return work(tx);
  });
}

export function officeRegistrationSqlState(error: unknown): string | undefined {
  return error instanceof postgres.PostgresError ? error.code : undefined;
}
