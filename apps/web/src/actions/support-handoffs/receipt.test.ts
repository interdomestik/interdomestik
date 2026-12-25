import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ admit: vi.fn(), authorize: vi.fn(), read: vi.fn() }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  // The real guard is proven in member-acceptance-chokepoints.test.ts.
  memberGuarded:
    (handler: (authorized: unknown, ...args: unknown[]) => unknown) =>
    async (...args: unknown[]) => {
      const admission = await mocks.admit();
      return admission.ok ? handler(admission.authorized, ...args) : admission.answer;
    },
}));
vi.mock('@interdomestik/domain-claims/support-handoffs/receipt', () => ({
  getMemberSupportHandoffReceipt: mocks.read,
}));

import { getLatestMemberSupportHandoff } from './receipt';

const authority = mintTestTenantAuthority('tenant-ks', { userId: 'member-1', role: 'member' });
const session = { user: { id: 'member-1', role: 'member', tenantId: 'tenant-ks' } };

describe('getLatestMemberSupportHandoff', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.authorize.mockResolvedValue({ authority, session });
    mocks.admit.mockResolvedValue({ ok: true, authorized: { authority, session } });
  });

  it('reads under the authority of the request session only', async () => {
    mocks.read.mockResolvedValue(null);
    await expect(getLatestMemberSupportHandoff()).resolves.toEqual({
      success: true,
      data: { readFor: 'member-1', receipt: null },
    });
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(authority);
  });

  it('refuses without a session and before acceptance', async () => {
    mocks.authorize.mockResolvedValueOnce(null);
    await expect(getLatestMemberSupportHandoff()).resolves.toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
    });
    mocks.admit.mockResolvedValueOnce({
      ok: false,
      answer: { success: false, error: 'acceptance_required', code: 'acceptance_required' },
    });
    await expect(getLatestMemberSupportHandoff()).resolves.toMatchObject({
      success: false,
      code: 'acceptance_required',
    });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('never turns a failed read into "nothing there"', async () => {
    mocks.read.mockRejectedValue(new Error('database unavailable'));
    await expect(getLatestMemberSupportHandoff()).resolves.toMatchObject({ success: false });
  });
});
