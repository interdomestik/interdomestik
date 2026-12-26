import { beforeEach, describe, expect, it, vi } from 'vitest';
import { caseOpen, refusedAuthority } from '@/lib/open-staff-case.test-support';
import { hoisted, renderPage } from './page-test-support';

describe('staff claim page denied roles', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['member', 'agent', 'admin', 'tenant_admin'])(
    'gives a %s the generic not-found before any claim read',
    async role => {
      hoisted.getSessionMock.mockResolvedValueOnce({
        user: { id: 'user-1', role, tenantId: 'tenant-a', branchId: 'branch-a' },
      });
      await expect(renderPage()).rejects.toThrow('notFound');
      expect(hoisted.getStaffClaimDetailMock).not.toHaveBeenCalled();
      expect(hoisted.getPublicStatusHistoryCoreMock).not.toHaveBeenCalled();
      expect(hoisted.getStaffAssignmentOptionsMock).not.toHaveBeenCalled();
      expect(hoisted.getAssignedStaffClaimDocumentsMock).not.toHaveBeenCalled();
      expect(caseOpen.recordCaseOpenRefused).toHaveBeenCalledExactlyOnceWith(
        refusedAuthority,
        'claim-1'
      );
      expect(caseOpen.recordCaseOpened).not.toHaveBeenCalled();
    }
  );

  it('records the opening under the reader authority before the case is shown', async () => {
    await renderPage();
    expect(caseOpen.recordCaseOpened).toHaveBeenCalledExactlyOnceWith(hoisted.current.authority, {
      claimId: 'claim-1',
      surface: 'staff',
    });
    expect(caseOpen.recordCaseOpenRefused).not.toHaveBeenCalled();
  });

  it('shows no case when its opening cannot be recorded', async () => {
    caseOpen.recordCaseOpened.mockRejectedValueOnce(new Error('not recorded'));
    await expect(renderPage()).rejects.toThrow('not recorded');
    expect(hoisted.getAssignedStaffClaimDocumentsMock).not.toHaveBeenCalled();
  });
});
