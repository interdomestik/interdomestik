import { refresh } from 'next/cache';
import { describe, expect, it } from 'vitest';
import {
  mockCreateGuardedBranchCore,
  mockUpdateGuardedBranchCore,
} from './admin-rbac.wrapper.test-support';
import { createBranch, updateBranch } from './admin-rbac.core';

describe('branch policy action contract', () => {
  it('refreshes the open route after a created branch, not after a refused one', async () => {
    mockCreateGuardedBranchCore.mockResolvedValueOnce({ error: 'Branch name is required' });
    expect(await createBranch({ name: 'Second' })).toMatchObject({ error: expect.any(String) });
    expect(refresh).not.toHaveBeenCalled();
    mockCreateGuardedBranchCore.mockResolvedValueOnce({
      success: true,
      data: { branchId: 'branch-2' },
    });
    expect(await createBranch({ name: 'Second' })).toMatchObject({ success: true });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('preserves the policy discriminant for both create and reactivation', async () => {
    const failure = {
      error: 'Only one active branch is allowed for this tenant.',
      code: 'single_branch_limit',
    };
    mockCreateGuardedBranchCore.mockResolvedValue(failure);
    mockUpdateGuardedBranchCore.mockResolvedValue(failure);
    expect(await createBranch({ name: 'Second' })).toEqual({ success: false, ...failure });
    expect(
      await updateBranch({ branchId: 'branch-2', data: { name: 'Second', isActive: true } })
    ).toEqual({ success: false, ...failure });
  });
});
