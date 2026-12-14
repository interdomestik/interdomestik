import { withPilotRoleCommandConnection } from './admin-connection-preflight';
import { readTenantAuthority, type TenantAuthority } from './tenant-authority';

export { pilotRoleSqlState } from './admin-connection-preflight';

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

export async function executePilotRole(
  authority: TenantAuthority,
  actor: PilotRoleActor,
  request: PilotRoleRequest,
  mode: 'write' | 'receipt'
): Promise<PilotRoleCommandOutcome> {
  // A delegated command resolves its operating tenant from the database delegation.
  const tenantId = request.delegationId ? null : readTenantAuthority(authority).tenantId;
  const outcome = await withPilotRoleCommandConnection(mode === 'receipt', async tx => {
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
  return outcome ?? 'closed';
}
