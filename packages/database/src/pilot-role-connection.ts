import type { PilotRoleTransaction } from './admin-connection-preflight';

type PilotRoleOutcome = 'applied' | 'inconclusive';

export function createPilotRoleConnection(
  begin: (
    work: (tx: PilotRoleTransaction) => Promise<PilotRoleOutcome | undefined>
  ) => Promise<PilotRoleOutcome | undefined> | undefined,
  PostgresError: abstract new (...args: never[]) => { code: string }
) {
  async function withPilotRoleCommandConnection(
    readOnly: boolean,
    work: (tx: PilotRoleTransaction) => Promise<PilotRoleOutcome>
  ) {
    return begin(async tx => {
      if (readOnly) await tx`SET TRANSACTION READ ONLY`;
      await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
      await tx`SET LOCAL statement_timeout = '8s'`;
      await tx`SET LOCAL lock_timeout = '2s'`;
      await tx`SET LOCAL idle_in_transaction_session_timeout = '10s'`;
      await tx`SET LOCAL synchronous_commit = on`;
      const [posture] = await tx<{ allowed: boolean }[]>`
      SELECT current_user = session_user AND rolcanlogin AND NOT
        (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
        AND pg_has_role('interdomestik_k1_role_call', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_role_owner', 'SET')
        AND NOT pg_has_role('interdomestik_k1_approval', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_approval', 'SET')
        AND NOT pg_has_role('interdomestik_k1_roster_call', 'USAGE')
        AND NOT pg_has_role('interdomestik_k1_roster_call', 'SET')
        AND NOT has_any_column_privilege('public."session"', 'SELECT, UPDATE')
        AND NOT has_any_column_privilege('public."user"', 'INSERT, UPDATE')
        AND NOT has_table_privilege('public.user_roles', 'INSERT, UPDATE, DELETE')
        AS allowed
      FROM pg_catalog.pg_roles WHERE rolname = current_user
    `;
      if (posture?.allowed !== true) return undefined;
      return work(tx);
    });
  }

  function pilotRoleSqlState(error: unknown): string | undefined {
    return error instanceof PostgresError ? error.code : undefined;
  }

  return { withPilotRoleCommandConnection, pilotRoleSqlState };
}
