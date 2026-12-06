import { auditLog, type TenantTransaction } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import type { UserSession } from '../types';
import { createRoleAssignmentId } from './role-id';

type RoleAudit = {
  authority: TenantAuthority;
  actor: UserSession['user'];
  targetId: string;
  action: 'user.role_granted' | 'user.role_revoked';
  role: string;
  branchId: string | null;
};

/** Failure rejects the role transaction, including the primary role and assignment writes. */
export async function recordRoleAudit(tx: TenantTransaction, event: RoleAudit): Promise<void> {
  const { tenantId } = readTenantAuthority(event.authority);
  const rows = await tx
    .insert(auditLog)
    .values({
      id: createRoleAssignmentId(),
      tenantId,
      actorId: event.actor.id,
      actorRole: event.actor.role,
      action: event.action,
      entityType: 'user',
      entityId: event.targetId,
      metadata: { role: event.role, branchId: event.branchId },
    })
    .returning({ id: auditLog.id });
  if (rows.length !== 1) throw new Error('Role audit did not persist');
}
