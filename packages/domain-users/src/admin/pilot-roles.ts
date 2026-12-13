import {
  executePilotRole,
  pilotRoleSqlState,
  type PilotRoleActor,
  type PilotRoleCommandOutcome,
  type PilotRoleRequest,
} from '@interdomestik/database/pilot-role-command';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

function expectedFailure(error: unknown): PilotRoleCommandOutcome | undefined {
  switch (pilotRoleSqlState(error)) {
    case 'PK103':
      return 'denied';
    case 'PK104':
      return 'closed';
    case 'PK105':
      return 'conflict';
    default:
      return undefined;
  }
}

// A disconnect can arrive before or after COMMIT. Only the matching durable
// receipt settles it. Reconciliation never invokes the mutation.
async function reconcilePilotRole(
  authority: TenantAuthority,
  actor: PilotRoleActor,
  request: PilotRoleRequest,
  writeError: unknown
): Promise<PilotRoleCommandOutcome> {
  try {
    const receipt = await executePilotRole(authority, actor, request, 'receipt');
    return receipt === 'applied' ? receipt : 'inconclusive';
  } catch (receiptError) {
    throw new AggregateError([writeError, receiptError], 'Pilot role outcome is inconclusive');
  }
}

export async function writePilotRole(
  authority: TenantAuthority,
  actor: PilotRoleActor,
  request: PilotRoleRequest
): Promise<PilotRoleCommandOutcome> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await executePilotRole(authority, actor, request, 'write');
    } catch (error) {
      const expected = expectedFailure(error);
      if (expected) return expected;
      const code = pilotRoleSqlState(error);
      if (code && ['40001', '40P01'].includes(code) && attempt === 0) continue;
      if (code && !code.startsWith('08') && !['40003', '57P01'].includes(code)) throw error;

      return reconcilePilotRole(authority, actor, request, error);
    }
  }
}
