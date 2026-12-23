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

// Generated from reviewed native public routine inventories. Never infer access at runtime.
// Identical lists share data only after each cluster and capability has matched exactly.
// A missing entry closes its cell. Keep the C-ordered data and its review hash together.
// prettier-ignore
const measuredOfficeRoutines236: readonly string[] = ['public.billing_invoices_scope_guard_fn()', 'public.billing_ledger_entries_append_only_fn()', 'public.billing_ledger_entries_scope_guard_fn()', 'public.cash_dist(money,money)', 'public.claim_authorities_insert_guard_fn()', 'public.claim_authorities_revoke_guard_fn()', 'public.claim_basis_jurisdiction_appropriate(text,text,uuid)', 'public.claim_category_open_for_intake(text)', 'public.claim_citation_copy_check_fn()', 'public.claim_correspondence_document_count_fn()', 'public.claim_correspondence_documents_insert_guard_fn()', 'public.claim_correspondence_follow_up_guard_fn()', 'public.claim_correspondence_insert_guard_fn()', 'public.claim_document_provenance_ok(text,text,text)', 'public.claim_documents_coordinates_frozen_fn()', 'public.claim_intake_category_guard_fn()', 'public.claim_register_reject_mutation_fn()', 'public.date_dist(date,date)', 'public.exchange_rate_check_completed(text,text,text)', 'public.exchange_rate_check_events_insert_fn()', 'public.exchange_rate_check_windows_insert_fn()', 'public.exchange_rate_head_at(text,text,timestamp with time zone)', 'public.exchange_rate_insert_guard_fn()', 'public.exchange_rate_reject_mutation_fn()', 'public.exchange_rate_verifications_insert_guard_fn()', 'public.exchange_rate_verifications_require_check_fn()', 'public.float4_dist(real,real)', 'public.float8_dist(double precision,double precision)', 'public.gbt_bit_compress(internal)', 'public.gbt_bit_consistent(internal,bit,smallint,oid,internal)', 'public.gbt_bit_penalty(internal,internal,internal)', 'public.gbt_bit_picksplit(internal,internal)', 'public.gbt_bit_same(public.gbtreekey_var,public.gbtreekey_var,internal)', 'public.gbt_bit_union(internal,internal)', 'public.gbt_bool_compress(internal)', 'public.gbt_bool_consistent(internal,boolean,smallint,oid,internal)', 'public.gbt_bool_fetch(internal)', 'public.gbt_bool_penalty(internal,internal,internal)', 'public.gbt_bool_picksplit(internal,internal)', 'public.gbt_bool_same(public.gbtreekey2,public.gbtreekey2,internal)', 'public.gbt_bool_union(internal,internal)', 'public.gbt_bpchar_compress(internal)', 'public.gbt_bpchar_consistent(internal,character,smallint,oid,internal)', 'public.gbt_bytea_compress(internal)', 'public.gbt_bytea_consistent(internal,bytea,smallint,oid,internal)', 'public.gbt_bytea_penalty(internal,internal,internal)', 'public.gbt_bytea_picksplit(internal,internal)', 'public.gbt_bytea_same(public.gbtreekey_var,public.gbtreekey_var,internal)', 'public.gbt_bytea_union(internal,internal)', 'public.gbt_cash_compress(internal)', 'public.gbt_cash_consistent(internal,money,smallint,oid,internal)', 'public.gbt_cash_distance(internal,money,smallint,oid,internal)', 'public.gbt_cash_fetch(internal)', 'public.gbt_cash_penalty(internal,internal,internal)', 'public.gbt_cash_picksplit(internal,internal)', 'public.gbt_cash_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_cash_union(internal,internal)', 'public.gbt_date_compress(internal)', 'public.gbt_date_consistent(internal,date,smallint,oid,internal)', 'public.gbt_date_distance(internal,date,smallint,oid,internal)', 'public.gbt_date_fetch(internal)', 'public.gbt_date_penalty(internal,internal,internal)', 'public.gbt_date_picksplit(internal,internal)', 'public.gbt_date_same(public.gbtreekey8,public.gbtreekey8,internal)', 'public.gbt_date_union(internal,internal)', 'public.gbt_decompress(internal)', 'public.gbt_enum_compress(internal)', 'public.gbt_enum_consistent(internal,anyenum,smallint,oid,internal)', 'public.gbt_enum_fetch(internal)', 'public.gbt_enum_penalty(internal,internal,internal)', 'public.gbt_enum_picksplit(internal,internal)', 'public.gbt_enum_same(public.gbtreekey8,public.gbtreekey8,internal)', 'public.gbt_enum_union(internal,internal)', 'public.gbt_float4_compress(internal)', 'public.gbt_float4_consistent(internal,real,smallint,oid,internal)', 'public.gbt_float4_distance(internal,real,smallint,oid,internal)', 'public.gbt_float4_fetch(internal)', 'public.gbt_float4_penalty(internal,internal,internal)', 'public.gbt_float4_picksplit(internal,internal)', 'public.gbt_float4_same(public.gbtreekey8,public.gbtreekey8,internal)', 'public.gbt_float4_union(internal,internal)', 'public.gbt_float8_compress(internal)', 'public.gbt_float8_consistent(internal,double precision,smallint,oid,internal)', 'public.gbt_float8_distance(internal,double precision,smallint,oid,internal)', 'public.gbt_float8_fetch(internal)', 'public.gbt_float8_penalty(internal,internal,internal)', 'public.gbt_float8_picksplit(internal,internal)', 'public.gbt_float8_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_float8_union(internal,internal)', 'public.gbt_inet_compress(internal)', 'public.gbt_inet_consistent(internal,inet,smallint,oid,internal)', 'public.gbt_inet_penalty(internal,internal,internal)', 'public.gbt_inet_picksplit(internal,internal)', 'public.gbt_inet_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_inet_union(internal,internal)', 'public.gbt_int2_compress(internal)', 'public.gbt_int2_consistent(internal,smallint,smallint,oid,internal)', 'public.gbt_int2_distance(internal,smallint,smallint,oid,internal)', 'public.gbt_int2_fetch(internal)', 'public.gbt_int2_penalty(internal,internal,internal)', 'public.gbt_int2_picksplit(internal,internal)', 'public.gbt_int2_same(public.gbtreekey4,public.gbtreekey4,internal)', 'public.gbt_int2_union(internal,internal)', 'public.gbt_int4_compress(internal)', 'public.gbt_int4_consistent(internal,integer,smallint,oid,internal)', 'public.gbt_int4_distance(internal,integer,smallint,oid,internal)', 'public.gbt_int4_fetch(internal)', 'public.gbt_int4_penalty(internal,internal,internal)', 'public.gbt_int4_picksplit(internal,internal)', 'public.gbt_int4_same(public.gbtreekey8,public.gbtreekey8,internal)', 'public.gbt_int4_union(internal,internal)', 'public.gbt_int8_compress(internal)', 'public.gbt_int8_consistent(internal,bigint,smallint,oid,internal)', 'public.gbt_int8_distance(internal,bigint,smallint,oid,internal)', 'public.gbt_int8_fetch(internal)', 'public.gbt_int8_penalty(internal,internal,internal)', 'public.gbt_int8_picksplit(internal,internal)', 'public.gbt_int8_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_int8_union(internal,internal)', 'public.gbt_intv_compress(internal)', 'public.gbt_intv_consistent(internal,interval,smallint,oid,internal)', 'public.gbt_intv_decompress(internal)', 'public.gbt_intv_distance(internal,interval,smallint,oid,internal)', 'public.gbt_intv_fetch(internal)', 'public.gbt_intv_penalty(internal,internal,internal)', 'public.gbt_intv_picksplit(internal,internal)', 'public.gbt_intv_same(public.gbtreekey32,public.gbtreekey32,internal)', 'public.gbt_intv_union(internal,internal)', 'public.gbt_macad8_compress(internal)', 'public.gbt_macad8_consistent(internal,macaddr8,smallint,oid,internal)', 'public.gbt_macad8_fetch(internal)', 'public.gbt_macad8_penalty(internal,internal,internal)', 'public.gbt_macad8_picksplit(internal,internal)', 'public.gbt_macad8_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_macad8_union(internal,internal)', 'public.gbt_macad_compress(internal)', 'public.gbt_macad_consistent(internal,macaddr,smallint,oid,internal)', 'public.gbt_macad_fetch(internal)', 'public.gbt_macad_penalty(internal,internal,internal)', 'public.gbt_macad_picksplit(internal,internal)', 'public.gbt_macad_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_macad_union(internal,internal)', 'public.gbt_numeric_compress(internal)', 'public.gbt_numeric_consistent(internal,numeric,smallint,oid,internal)', 'public.gbt_numeric_penalty(internal,internal,internal)', 'public.gbt_numeric_picksplit(internal,internal)', 'public.gbt_numeric_same(public.gbtreekey_var,public.gbtreekey_var,internal)', 'public.gbt_numeric_union(internal,internal)', 'public.gbt_oid_compress(internal)', 'public.gbt_oid_consistent(internal,oid,smallint,oid,internal)', 'public.gbt_oid_distance(internal,oid,smallint,oid,internal)', 'public.gbt_oid_fetch(internal)', 'public.gbt_oid_penalty(internal,internal,internal)', 'public.gbt_oid_picksplit(internal,internal)', 'public.gbt_oid_same(public.gbtreekey8,public.gbtreekey8,internal)', 'public.gbt_oid_union(internal,internal)', 'public.gbt_text_compress(internal)', 'public.gbt_text_consistent(internal,text,smallint,oid,internal)', 'public.gbt_text_penalty(internal,internal,internal)', 'public.gbt_text_picksplit(internal,internal)', 'public.gbt_text_same(public.gbtreekey_var,public.gbtreekey_var,internal)', 'public.gbt_text_union(internal,internal)', 'public.gbt_time_compress(internal)', 'public.gbt_time_consistent(internal,time without time zone,smallint,oid,internal)', 'public.gbt_time_distance(internal,time without time zone,smallint,oid,internal)', 'public.gbt_time_fetch(internal)', 'public.gbt_time_penalty(internal,internal,internal)', 'public.gbt_time_picksplit(internal,internal)', 'public.gbt_time_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_time_union(internal,internal)', 'public.gbt_timetz_compress(internal)', 'public.gbt_timetz_consistent(internal,time with time zone,smallint,oid,internal)', 'public.gbt_ts_compress(internal)', 'public.gbt_ts_consistent(internal,timestamp without time zone,smallint,oid,internal)', 'public.gbt_ts_distance(internal,timestamp without time zone,smallint,oid,internal)', 'public.gbt_ts_fetch(internal)', 'public.gbt_ts_penalty(internal,internal,internal)', 'public.gbt_ts_picksplit(internal,internal)', 'public.gbt_ts_same(public.gbtreekey16,public.gbtreekey16,internal)', 'public.gbt_ts_union(internal,internal)', 'public.gbt_tstz_compress(internal)', 'public.gbt_tstz_consistent(internal,timestamp with time zone,smallint,oid,internal)', 'public.gbt_tstz_distance(internal,timestamp with time zone,smallint,oid,internal)', 'public.gbt_uuid_compress(internal)', 'public.gbt_uuid_consistent(internal,uuid,smallint,oid,internal)', 'public.gbt_uuid_fetch(internal)', 'public.gbt_uuid_penalty(internal,internal,internal)', 'public.gbt_uuid_picksplit(internal,internal)', 'public.gbt_uuid_same(public.gbtreekey32,public.gbtreekey32,internal)', 'public.gbt_uuid_union(internal,internal)', 'public.gbt_var_decompress(internal)', 'public.gbt_var_fetch(internal)', 'public.gbtreekey16_in(cstring)', 'public.gbtreekey16_out(public.gbtreekey16)', 'public.gbtreekey2_in(cstring)', 'public.gbtreekey2_out(public.gbtreekey2)', 'public.gbtreekey32_in(cstring)', 'public.gbtreekey32_out(public.gbtreekey32)', 'public.gbtreekey4_in(cstring)', 'public.gbtreekey4_out(public.gbtreekey4)', 'public.gbtreekey8_in(cstring)', 'public.gbtreekey8_out(public.gbtreekey8)', 'public.gbtreekey_var_in(cstring)', 'public.gbtreekey_var_out(public.gbtreekey_var)', 'public.int2_dist(smallint,smallint)', 'public.int4_dist(integer,integer)', 'public.int8_dist(bigint,bigint)', 'public.interval_dist(interval,interval)', 'public.legal_acceptance_reject_mutation()', 'public.legal_acceptance_stamp()', 'public.legal_document_version_insert_guard()', 'public.member_leads_legacy_consent_guard_fn()', 'public.member_referral_reward_type_fixed()', 'public.member_referral_reward_type_percent()', 'public.membership_claim_require_sale_fn()', 'public.membership_individual_sale_guard_fn()', 'public.membership_individual_sale_hash(text,text,text,text,text,bigint,text)', 'public.membership_plan_version_guard_fn()', 'public.membership_port_reject_mutation_fn()', 'public.membership_sale_claim_assign_id_fn()', 'public.membership_sale_post_charge_fn()', 'public.membership_sale_rate_at(text,text,timestamp with time zone)', 'public.membership_sale_rate_verification_age_fn()', 'public.membership_sale_require_charge_fn()', 'public.membership_sale_void_state_fn()', 'public.oid_dist(oid,oid)', 'public.provision_exchange_rate_book_fn()', 'public.sponsor_handover_cancel_attempts_guard_fn()', 'public.sponsor_handover_charges_guard_fn()', 'public.sponsor_handover_intents_guard_fn()', 'public.sponsor_reject_update_fn()', 'public.sponsor_roster_entries_guard_fn()', 'public.sponsor_terms_guard_fn()', 'public.time_dist(time without time zone,time without time zone)', 'public.ts_dist(timestamp without time zone,timestamp without time zone)', 'public.tstz_dist(timestamp with time zone,timestamp with time zone)'];
const officeAdditionalRoutines: Readonly<Record<string, readonly string[] | undefined>> = {
  '16/stock/interdomestik_office_call': measuredOfficeRoutines236,
  '16/stock/interdomestik_office_scope_issuer': measuredOfficeRoutines236,
  '16/supabaseShaped/interdomestik_office_call': measuredOfficeRoutines236,
  '16/supabaseShaped/interdomestik_office_scope_issuer': measuredOfficeRoutines236,
  '17/stock/interdomestik_office_call': measuredOfficeRoutines236,
  '17/stock/interdomestik_office_scope_issuer': measuredOfficeRoutines236,
  '17/supabaseShaped/interdomestik_office_call': measuredOfficeRoutines236,
  '17/supabaseShaped/interdomestik_office_scope_issuer': measuredOfficeRoutines236,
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
