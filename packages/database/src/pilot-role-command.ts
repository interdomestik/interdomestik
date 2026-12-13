import postgres from 'postgres';

import { readTenantAuthority, type TenantAuthority } from './tenant-authority';

export type PilotRoleRequest = Readonly<{
  operationKey: string;
  targetId: string;
  operation: 'grant' | 'revoke';
  role: string;
  branchId?: string;
  delegationId?: string;
}>;

export type PilotRoleActor = Readonly<{ id: string; sessionId: string }>;

export type PilotRoleCommandOutcome = 'applied' | 'inconclusive' | 'closed' | 'denied' | 'conflict';

let pool: postgres.Sql | undefined;

function commandPool(): postgres.Sql | undefined {
  const connection = process.env.K1_ROLE_COMMAND_DATABASE_URL;
  if (!connection) return undefined;
  pool ??= postgres(connection, {
    max: 1,
    prepare: false,
    connect_timeout: 5,
    idle_timeout: 15,
    ssl: process.env.NODE_ENV === 'production' ? 'require' : undefined,
  });
  return pool;
}

export async function executePilotRole(
  authority: TenantAuthority,
  actor: PilotRoleActor,
  request: PilotRoleRequest,
  mode: 'write' | 'receipt'
): Promise<PilotRoleCommandOutcome> {
  const client = commandPool();
  if (!client) return 'closed';
  // A delegated command resolves its operating tenant from the database delegation.
  const tenantId = request.delegationId ? null : readTenantAuthority(authority).tenantId;
  return client.begin(async tx => {
    if (mode === 'receipt') await tx`SET TRANSACTION READ ONLY`;
    await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
    await tx`SET LOCAL statement_timeout = '8s'`;
    await tx`SET LOCAL lock_timeout = '2s'`;
    await tx`SET LOCAL idle_in_transaction_session_timeout = '10s'`;
    await tx`SET LOCAL synchronous_commit = on`;
    const [{ allowed }] = await tx<{ allowed: boolean }[]>`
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
    if (!allowed) return 'closed';
    const routine = mode === 'write' ? 'k1_pilot_role_mutation' : 'k1_pilot_role_receipt';
    const [row] = await tx<{ applied: boolean | null }[]>`
      SELECT public.${tx(routine)}(
        ${tenantId}, ${actor.id}, ${actor.sessionId}, ${request.operationKey}::uuid,
        ${request.targetId}, ${request.operation}, ${request.role}, ${request.branchId ?? null},
        ${request.delegationId ?? null}::uuid
      ) AS applied
    `;
    return row?.applied === true ? 'applied' : 'inconclusive';
  });
}

export function pilotRoleSqlState(error: unknown): string | undefined {
  return error instanceof postgres.PostgresError ? error.code : undefined;
}
