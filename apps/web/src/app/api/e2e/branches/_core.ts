import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { lockBranchPolicy } from '@interdomestik/database/branch-policy-lock';
import { branches } from '@interdomestik/database/schema';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  canActivateBranch,
  SINGLE_BRANCH_LIMIT,
} from '@interdomestik/domain-users/admin/branch-policy';
import { and, eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';

export type E2EBranchAction = 'create' | 'update';

export interface E2EBranchParams {
  action: E2EBranchAction;
  name?: string;
  code?: string;
  isActive?: boolean;
  tenantId?: string;
}

export async function handleE2EBranchOperation(params: E2EBranchParams) {
  const { action, name, code, isActive } = params;
  if (action !== 'create' && action !== 'update') throw new Error('Unknown action');
  if (!name || !code) throw new Error('Missing fields');
  const request = await authorizeSessionTenant();
  if (!request) throw new Error('Missing session');
  const { authority } = request;
  const { tenantId } = readTenantAuthority(authority);

  if (action === 'create') {
    if (params.tenantId !== tenantId) throw new Error('Unknown tenant for session');
    const id = nanoid();
    const slug = code.toLowerCase();

    return withTenantAuthority(authority, async tx => {
      await lockBranchPolicy(tx, tenantId);
      if ((isActive ?? true) && !(await canActivateBranch(tx, tenantId))) {
        return { success: false, ...SINGLE_BRANCH_LIMIT };
      }
      await tx.insert(branches).values({
        id,
        tenantId,
        name,
        code,
        slug,
        isActive: isActive ?? true,
      });
      return { success: true, id };
    });
  }

  const [updated] = await withTenantAuthority(authority, tx =>
    tx
      .update(branches)
      .set({ name })
      .where(and(eq(branches.tenantId, tenantId), eq(branches.code, code)))
      .returning({ id: branches.id })
  );
  if (!updated) throw new Error('Unknown branch for session');
  return { success: true };
}
