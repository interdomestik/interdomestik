import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getActionContext: vi.fn(),
  revalidatePath: vi.fn(),
  withTenantAuthority: vi.fn(),
}));

// The app wrapper, the app core and the domain command are real; only the transaction is replaced.
vi.mock('./context', () => ({ getActionContext: mocks.getActionContext }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantAuthority,
}));
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }));
vi.mock('@/lib/notifications', () => ({
  clearSupportHandoffPublicResponseNotifications: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));

import { acceptSupportHandoff, closeSupportHandoff, reassignSupportHandoff } from './lifecycle';
import { updateSupportHandoffPublicResponse } from './response';

function formData() {
  const data = new FormData();
  data.set('handoffId', 'handoff-1');
  data.set('expectedVersion', '2');
  data.set('publicResponse', 'Member-visible response');
  data.set('nextStaffId', 'staff-2');
  data.set('reason', 'On leave');
  data.set('tenantId', 'tenant-1');
  return data;
}

function signIn(role: string, tenantId: string) {
  const authority = mintTestTenantAuthority(tenantId);
  mocks.getActionContext.mockResolvedValue({
    authority,
    requestHeaders: new Headers(),
    session: { user: { branchId: 'branch-1', id: 'user-1', role, tenantId } },
  });
  return authority;
}

const row = {
  handoffId: 'handoff-1',
  lifecycleVersion: 3,
  memberId: 'member-1',
  publicResponseVersion: 3,
  tenantId: 'tenant-1',
};

const ACTIONS = [
  ['accept', () => acceptSupportHandoff(null, formData()), 'it could be accepted', [row]],
  ['reassign', () => reassignSupportHandoff(null, formData()), 'it could be reassigned', [row]],
  ['close', () => closeSupportHandoff(null, formData()), 'it could be closed', [row]],
  [
    'response',
    () => updateSupportHandoffPublicResponse(formData()),
    'response could be updated',
    row,
  ],
] as const;

describe.each(ACTIONS)('support handoff %s outcome', (name, run, change, written) => {
  beforeEach(() => vi.clearAllMocks());

  it('returns the confirmed success', async () => {
    signIn('staff', 'tenant-1');
    if (name === 'reassign') mocks.withTenantAuthority.mockResolvedValueOnce({ id: 'staff-2' });
    mocks.withTenantAuthority.mockResolvedValueOnce(written);
    await expect(run()).resolves.toMatchObject({ success: true });
    expect(mocks.revalidatePath).toHaveBeenCalled();
  });

  it.each(['member', 'agent', 'branch_manager'])('returns the refusal for a %s', async role => {
    signIn(role, 'tenant-1');
    await expect(run()).resolves.toEqual({ success: false, error: 'Unauthorized' });
    expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('returns the refusal for another tenant, scoped by the session and not by the form', async () => {
    const authority = signIn('staff', 'tenant-2');
    if (name === 'reassign') mocks.withTenantAuthority.mockResolvedValueOnce({ id: 'staff-2' });
    mocks.withTenantAuthority.mockResolvedValueOnce(name === 'response' ? undefined : []);
    await expect(run()).resolves.toEqual({
      success: false,
      error: `Handoff changed before ${change}`,
    });
    for (const [scope] of mocks.withTenantAuthority.mock.calls) expect(scope).toBe(authority);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
