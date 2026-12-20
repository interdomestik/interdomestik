import { beforeEach, describe, expect, it, vi } from 'vitest';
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
    }
  );
});
