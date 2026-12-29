import { authority, mocks } from './notify.test-support';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendClaimAssignedEmail } from '../email';
import {
  clearSupportHandoffPublicResponseNotifications,
  notifyClaimAssigned,
  sendNotification,
} from './notify';

describe('sendNotification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFirst.mockReset();
    mocks.delete.mockReturnValue({ where: mocks.deleteWhere });
    mocks.deleteWhere.mockResolvedValue(undefined);
    mocks.insert.mockReturnValue({ values: mocks.insertValues });
    mocks.onConflictDoNothing.mockResolvedValue(undefined);
  });

  it('rejects when tenant does not match user tenant', async () => {
    mocks.findFirst.mockImplementationOnce(
      ({ where }: { where: (...args: unknown[]) => unknown }) => {
        where({ id: 'user.id', tenantId: 'user.tenant_id' }, { eq: vi.fn(() => ({ eq: true })) });
        return Promise.resolve({
          email: 'verified@example.com',
          emailVerified: true,
          tenantId: 'tenant-2',
        });
      }
    );

    const result = await sendNotification(
      'user-1',
      'new_message',
      { claimId: 'claim-1' },
      { authority }
    );

    expect(result).toEqual({ success: false, error: 'Tenant mismatch for notification' });
    expect(mocks.withTenant).toHaveBeenCalledWith(
      'tenant-1',
      expect.anything(),
      expect.any(Object)
    );
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('refuses to notify without a tenant authority and touches no tenant data', async () => {
    const result = await sendNotification(
      'user-1',
      'new_message',
      { claimId: 'claim-1' },
      { authority: undefined as never }
    );

    expect(result).toEqual({ success: false, error: 'Missing tenant authority for notification' });
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('persists an in-app notification when the recipient email is not verified', async () => {
    mocks.findFirst.mockResolvedValueOnce({
      email: 'unverified@example.com',
      emailVerified: false,
      tenantId: 'tenant-1',
    });

    const result = await sendNotification(
      'user-1',
      'new_message',
      { claimId: 'claim-1' },
      { authority }
    );

    expect(result).toEqual({ success: true });
    expect(mocks.withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));
    for (const call of mocks.withTenantContext.mock.calls) expect(call[0]).toBe(authority);
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        type: 'new_message',
      })
    );
  });

  it('reports a rejected payment inbox write without its database parameters', async () => {
    mocks.findFirst.mockResolvedValueOnce({ tenantId: 'tenant-1' });
    mocks.insertValues.mockRejectedValueOnce(new Error('private payment note'));
    using log = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      sendNotification(
        'user-1',
        'payment_verification_update',
        { status: 'rejected' },
        { authority }
      )
    ).resolves.toEqual({ success: false, error: 'Database error' });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Failed to create in-app notification [payment_verification_update]',
      expect.objectContaining({ cause: { name: 'Error' } })
    );
  });

  it('clears in-app support handoff public response notifications for a closed handoff', async () => {
    const result = await clearSupportHandoffPublicResponseNotifications(
      'member-1',
      { id: 'handoff-1' },
      { authority }
    );

    expect(result).toEqual({ success: true });
    expect(mocks.withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));
    for (const call of mocks.withTenantContext.mock.calls) expect(call[0]).toBe(authority);
    expect(mocks.delete).toHaveBeenCalledWith(expect.anything());
    expect(mocks.deleteWhere).toHaveBeenCalledWith(expect.objectContaining({ scoped: true }));
    expect(mocks.withTenant).toHaveBeenCalledWith(
      'tenant-1',
      'notifications.tenant_id',
      expect.any(Object)
    );
  });
});

describe('notifyClaimAssigned staff eligibility', () => {
  const recipient = (role: string) => ({
    email: 'staff@example.com',
    emailVerified: true,
    tenantId: 'tenant-1',
    role,
  });
  const assign = () =>
    notifyClaimAssigned(
      'staff-1',
      'staff@example.com',
      { id: 'claim-1', title: 'CLAIM-TITLE' },
      'Assigner',
      { authority }
    );
  // The email lookup runs after the write, without being awaited by the writer.
  const settle = async () => {
    await vi.waitFor(() => expect(mocks.findFirst).toHaveBeenCalledTimes(3));
    await new Promise(resolve => setTimeout(resolve, 0));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFirst.mockReset();
    mocks.insert.mockReturnValue({ values: mocks.insertValues });
  });

  it('writes no row when the recipient is demoted before the insert transaction', async () => {
    mocks.findFirst
      .mockResolvedValueOnce(recipient('staff'))
      .mockResolvedValueOnce(recipient('member'));

    expect(await assign()).toEqual({ success: false, error: 'Recipient is not staff' });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(sendClaimAssignedEmail).not.toHaveBeenCalled();
  });

  it('sends no assignment email when the dispatch lookup finds a member', async () => {
    mocks.findFirst
      .mockResolvedValueOnce(recipient('staff'))
      .mockResolvedValueOnce(recipient('staff'))
      .mockResolvedValueOnce(recipient('member'));

    expect(await assign()).toEqual({ success: true });
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'claim_assigned', actionUrl: '/staff/claims/claim-1' })
    );
    await settle();
    expect(sendClaimAssignedEmail).not.toHaveBeenCalled();
  });

  it('sends the assignment email while the recipient is still staff', async () => {
    mocks.findFirst.mockResolvedValue(recipient('staff'));

    expect(await assign()).toEqual({ success: true });
    await settle();
    expect(sendClaimAssignedEmail).toHaveBeenCalledWith(
      'staff@example.com',
      { id: 'claim-1', title: 'CLAIM-TITLE' },
      'Assigner'
    );
  });
});
