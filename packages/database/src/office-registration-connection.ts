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

/** Closes the dedicated pool (tests and shutdown). */
export async function closeOfficeRegistrationPool() {
  const pool = officeRegistrationPool;
  officeRegistrationPool = undefined;
  await pool?.sql.end({ timeout: 1 });
}

/**
 * One short Read Committed Billing transaction on the dedicated office login. The login must
 * inherit only interdomestik_office_call; any other capability, a bypassing posture or direct
 * table access closes the command (undefined) before a routine runs.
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
    const [posture] = await tx<{ allowed: boolean }[]>`
      SELECT current_user = session_user AND rolcanlogin AND NOT
        (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
        AND pg_has_role('interdomestik_office_call', 'USAGE')
        AND NOT pg_has_role('interdomestik_office_billing_owner', 'USAGE')
        AND NOT pg_has_role('interdomestik_office_billing_owner', 'SET')
        AND NOT pg_has_role('interdomestik_office_scope_issuer', 'USAGE')
        AND NOT pg_has_role('interdomestik_office_scope_issuer', 'SET')
        AND NOT pg_has_role('interdomestik_k1_role_owner', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_role_owner', 'SET')
        AND NOT pg_has_role('interdomestik_k1_role_call', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_role_call', 'SET')
        AND NOT pg_has_role('interdomestik_k1_roster_call', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_roster_call', 'SET')
        AND NOT pg_has_role('interdomestik_k1_approval', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_approval', 'SET')
        AND NOT has_any_column_privilege('public.office_registrations', 'SELECT, INSERT, UPDATE')
        AND NOT has_any_column_privilege('public.membership_import_rows', 'SELECT, INSERT, UPDATE')
        AND NOT has_table_privilege('public.membership_periods', 'SELECT, INSERT')
        AS allowed
      FROM pg_catalog.pg_roles WHERE rolname = current_user
    `;
    if (posture?.allowed !== true) return undefined;
    return work(tx);
  });
}

export function officeRegistrationSqlState(error: unknown): string | undefined {
  return error instanceof postgres.PostgresError ? error.code : undefined;
}
