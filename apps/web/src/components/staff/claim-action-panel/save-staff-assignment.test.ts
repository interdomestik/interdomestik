import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveStaffAssignment } from './save-staff-assignment';

const mocks = vi.hoisted(() => ({
  assignClaim: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/actions/staff-claims.core', () => ({ assignClaim: mocks.assignClaim }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.assignClaim.mockResolvedValue({ success: true });
});
afterEach(() => vi.unstubAllGlobals());

function setup(assignmentExitHref: string | undefined = '/mk/staff/claims') {
  const replace = vi.fn();
  const refresh = vi.fn();
  vi.stubGlobal('location', { replace });
  const input = {
    assignmentOptions: [{ id: 'staff-other', label: 'Office colleague' }],
    assignmentExitHref,
    claimId: 'claim-1',
    refresh,
    selectedAssigneeId: 'staff-other',
    staffId: 'staff-me',
    t: (key: string) => key,
  };
  return { input, refresh, replace };
}

describe('successful assignment destination', () => {
  it('replaces the full document with the localized queue after assigning away from branchless staff', async () => {
    const { input, refresh, replace } = setup();
    await saveStaffAssignment(input);

    expect(mocks.assignClaim).toHaveBeenCalledWith('claim-1', 'staff-other');
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/mk/staff/claims');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('keeps refresh for staff whose branch continues to permit the detail', async () => {
    const { input, refresh, replace } = setup();
    await saveStaffAssignment({ ...input, assignmentExitHref: undefined });

    expect(replace).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each(['staff-me', ''])(
    'keeps refresh when assigning to self or nobody (%s)',
    async selectedAssigneeId => {
      const { input, refresh, replace } = setup();
      await saveStaffAssignment({ ...input, selectedAssigneeId });

      expect(mocks.assignClaim).toHaveBeenCalledWith('claim-1', selectedAssigneeId || null);
      expect(replace).not.toHaveBeenCalled();
      expect(refresh).toHaveBeenCalledOnce();
    }
  );

  it('keeps a refused assignment on the current page with its existing error', async () => {
    const { input, refresh, replace } = setup();
    mocks.assignClaim.mockResolvedValue({ success: false, error: 'Assignment refused' });
    await saveStaffAssignment(input);

    expect(mocks.error).toHaveBeenCalledWith('staff_actions.error.title', {
      description: 'Assignment refused',
    });
    expect(mocks.success).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
