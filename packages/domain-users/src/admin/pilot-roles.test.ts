import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('@interdomestik/database/pilot-role-command', () => ({
  executePilotRole: mocks.execute,
  pilotRoleSqlState: (error: { code?: string }) => error.code,
}));

import { writePilotRole } from './pilot-roles';

const authority = mintTestTenantAuthority('test-pilot');
const actor = { id: 'test-actor', sessionId: 'test-session' };
const request = {
  operationKey: '7b35f617-a97e-42ef-a40c-17930750666f',
  targetId: 'test-target',
  operation: 'revoke',
  role: 'agent',
  branchId: 'test-branch',
} as const;

describe('K1 writer recovery', () => {
  beforeEach(() => {
    mocks.execute.mockReset();
  });

  it.each(['40001', '40P01'])(
    'retries the confirmed %s rollback once with the same key',
    async code => {
      mocks.execute.mockRejectedValueOnce({ code }).mockResolvedValueOnce('applied');
      await expect(writePilotRole(authority, actor, request)).resolves.toBe('applied');
      expect(mocks.execute.mock.calls).toEqual([
        [authority, actor, request, 'write'],
        [authority, actor, request, 'write'],
      ]);
    }
  );

  it.each(['inconclusive', 'applied'])(
    'reports %s after read-only recovery of an unknown commit',
    async receipt => {
      mocks.execute
        .mockRejectedValueOnce(new Error('connection closed'))
        .mockResolvedValueOnce(receipt);
      await expect(writePilotRole(authority, actor, request)).resolves.toBe(receipt);
      expect(mocks.execute.mock.calls).toEqual([
        [authority, actor, request, 'write'],
        [authority, actor, request, 'receipt'],
      ]);
    }
  );

  it('does not replay a second confirmed rollback or a lock timeout', async () => {
    mocks.execute.mockRejectedValue({ code: '40P01' });
    await expect(writePilotRole(authority, actor, request)).rejects.toMatchObject({
      code: '40P01',
    });
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    mocks.execute.mockReset();
    mocks.execute.mockRejectedValue({ code: '55P03' });
    await expect(writePilotRole(authority, actor, request)).rejects.toMatchObject({
      code: '55P03',
    });
    expect(mocks.execute).toHaveBeenCalledOnce();
  });
});
