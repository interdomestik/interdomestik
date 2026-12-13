'use server';

import { actionFailure, defineAction } from '@/lib/safe-action';
import { writePilotRole } from '@interdomestik/domain-users/admin/pilot-roles';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';
import { revalidateAdminUserPage } from './admin-rbac-authority';

export const mutatePilotRole = defineAction({
  name: 'adminPilotRoles.write',
  basis: { kind: 'role', roles: [ROLES.tenant_admin, ROLES.super_admin] },
  input: z.strictObject({
    operationKey: z.uuid(),
    targetId: z.string().min(1).max(200),
    operation: z.enum(['grant', 'revoke']),
    role: z.string().min(1).max(32),
    branchId: z.string().min(1).max(200).optional(),
    delegationId: z.uuid().optional(),
  }),
  subject: { type: 'user', from: 'targetId' },
  async handler(input, { authority, session }) {
    if ((session.user.role === ROLES.super_admin) !== Boolean(input.delegationId)) {
      return actionFailure('FORBIDDEN');
    }
    const outcome = await writePilotRole(
      authority,
      { id: session.user.id, sessionId: session.session.id },
      input
    );
    if (outcome === 'denied') return actionFailure('FORBIDDEN');
    if (outcome !== 'applied') return actionFailure(`PILOT_ROLE_${outcome.toUpperCase()}`);
    revalidateAdminUserPage(undefined, input.targetId);
    return { outcome };
  },
});
