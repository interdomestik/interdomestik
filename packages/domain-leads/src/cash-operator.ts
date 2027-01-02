import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
import { CashDecisionError } from './cash-decision-state';

export function cashOperator(authority: TenantAuthority) {
  const { purpose, principal, tenantId, accessTenantId } = readTenantAuthority(authority);
  if (
    purpose !== 'session' ||
    tenantId !== accessTenantId ||
    !principal ||
    !isStaffOrHigher(principal.role)
  )
    throw new CashDecisionError('FORBIDDEN');
  const scoped = principal.role === 'staff' || principal.role === 'branch_manager';
  if (scoped && !principal.branchId) throw new CashDecisionError('NOT_FOUND');
  return { tenantId, actor: principal, branch: scoped ? principal.branchId : null };
}

export function requireCashOperatorAccess(
  { actor, branch }: ReturnType<typeof cashOperator>,
  lead: { branchId: string; agentId: string }
) {
  if (branch && lead.branchId !== branch) throw new CashDecisionError('NOT_FOUND');
  if (lead.agentId === actor.userId) throw new CashDecisionError('FORBIDDEN');
}
