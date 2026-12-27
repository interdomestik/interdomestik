import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ admit: vi.fn(), authorize: vi.fn(), read: vi.fn() }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
// The real admission is proven in member-acceptance-chokepoints.test.ts.
vi.mock('@/lib/privacy/require-member-acceptance', () => ({ requireAdmittedMember: mocks.admit }));
vi.mock('@interdomestik/domain-claims/support-handoffs/receipt', () => ({
  getMemberSupportHandoffReceiptOfDraft: mocks.read,
}));

import { actionFailure } from '@/lib/safe-action';
import { getMemberSupportHandoffOfDraft } from './receipt';

const authority = mintTestTenantAuthority('tenant-ks', { userId: 'member-1', role: 'member' });
const session = { user: { id: 'member-1', role: 'member', tenantId: 'tenant-ks' } };

const draft = { operationId: '0b8f2f8e-2f43-4c55-9a53-0a3c5a6d7e81' };

describe('getMemberSupportHandoffOfDraft', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.authorize.mockResolvedValue({ authority, session });
    mocks.admit.mockResolvedValue({ ok: true, authorized: { authority, session } });
  });

  it('reads the message of this draft under the authority of the request session only', async () => {
    mocks.read.mockResolvedValue(null);
    await expect(getMemberSupportHandoffOfDraft(draft)).resolves.toEqual({
      success: true,
      data: { readFor: 'member-1', receipt: null },
    });
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(authority, draft.operationId);
  });

  it.each([{}, { operationId: 'latest' }, { ...draft, memberId: 'member-2' }])(
    'reads nothing for the input %o',
    async input => {
      const forged = input as typeof draft;
      await expect(getMemberSupportHandoffOfDraft(forged)).resolves.toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
      expect(mocks.read).not.toHaveBeenCalled();
    }
  );

  it('refuses without a session and before acceptance', async () => {
    mocks.authorize.mockResolvedValueOnce(null);
    await expect(getMemberSupportHandoffOfDraft(draft)).resolves.toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
    });
    mocks.admit.mockResolvedValueOnce({
      ok: false,
      failure: actionFailure('acceptance_required'),
    });
    await expect(getMemberSupportHandoffOfDraft(draft)).resolves.toMatchObject({
      success: false,
      code: 'acceptance_required',
    });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('never turns a failed read into "nothing there"', async () => {
    mocks.read.mockRejectedValue(new Error('database unavailable'));
    await expect(getMemberSupportHandoffOfDraft(draft)).resolves.toMatchObject({ success: false });
  });
});
