import { authorizedSession } from '@/test/safe-action-harness';
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), resend: vi.fn() }));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('../server/verification.core', async () => ({
  ...(await vi.importActual<typeof import('../server/schemas')>('../server/schemas')),
  resendActivationInviteCore: mocks.resend,
}));

import { resendActivationInviteAction } from './verification';

describe('resending an activation invite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorize.mockResolvedValue(
      authorizedSession({ id: 'admin-1', tenantId: 'tenant-a', role: 'admin' })
    );
  });

  it.each([
    [{ success: false, error: 'already_active' }, 1],
    [{ success: false, error: 'cooldown' }, 0],
    [{ success: false, error: 'not_found' }, 0],
    [{ success: false, error: 'delivery_failed' }, 1],
    [{ success: true, invite: 'sent' }, 1],
  ])('answers %o with %i route refreshes', async (result, refreshes) => {
    mocks.resend.mockResolvedValue(result);
    expect(await resendActivationInviteAction({ attemptId: 'attempt-1' })).toEqual(result);
    expect(refresh).toHaveBeenCalledTimes(refreshes);
  });
});
