import { actionFailure, type ActionFailure } from '@/lib/safe-action.failure';
import type { ProtectedActionContext } from '@/lib/safe-action.types';
import { lockBranchPolicy } from '@interdomestik/database/branch-policy-lock';
import { branches } from '@interdomestik/database/schema';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  canActivateBranch,
  SINGLE_BRANCH_LIMIT,
} from '@interdomestik/domain-users/admin/branch-policy';
import { and, eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { z } from 'zod';

const branchFields = {
  name: z.string().regex(/\S/u),
  code: z.string().regex(/^[a-zA-Z0-9_-]+$/u),
};
const branchOperation = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    ...branchFields,
    isActive: z.boolean().optional(),
    // The create fixture can assert which tenant it expects its admin session to use.
    expectedTenant: z.string().min(1),
  }),
  z.strictObject({ action: z.literal('update'), ...branchFields }),
]);
export const e2eBranchSchema = z.strictObject({ operation: branchOperation });

type BranchFixtureResult =
  { success: true; id?: string } | ({ success: false } & typeof SINGLE_BRANCH_LIMIT);

export async function handleE2EBranchOperation(
  params: z.infer<typeof branchOperation>,
  { authority, tenantId }: Pick<ProtectedActionContext, 'authority' | 'tenantId'>
): Promise<BranchFixtureResult | ActionFailure> {
  const { action, name, code } = params;

  if (action === 'create') {
    if (params.expectedTenant !== tenantId) {
      return actionFailure('FORBIDDEN_SCOPE_MISMATCH', undefined, { reason: 'cross_tenant' });
    }
    const id = nanoid();
    const slug = code.toLowerCase();
    const isActive = params.isActive ?? true;

    return withTenantAuthority(authority, async tx => {
      await lockBranchPolicy(tx, tenantId);
      if (isActive && !(await canActivateBranch(tx, tenantId))) {
        return { success: false, ...SINGLE_BRANCH_LIMIT };
      }
      await tx.insert(branches).values({
        id,
        tenantId,
        name,
        code,
        slug,
        isActive,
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
  if (!updated) return actionFailure('NOT_FOUND');
  return { success: true };
}
