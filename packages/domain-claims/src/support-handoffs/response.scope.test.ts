import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mocks } from './response.test-support';
import { updateSupportHandoffPublicResponseCore } from './response';

const tenantId = 'tenant-1';
const staffId = 'staff-1';
const authority = mintTestTenantAuthority(tenantId, { userId: staffId, role: 'staff' });

describe('support handoff public response admission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    { missingScope: 'branch', branchId: null, staffAuthority: authority },
    { missingScope: 'authority', branchId: 'branch-1', staffAuthority: null },
  ])(
    'refuses a staff response missing $missingScope before side effects',
    async ({ branchId, staffAuthority }) => {
      await expect(
        updateSupportHandoffPublicResponseCore(
          {
            authority: staffAuthority,
            handoffId: 'handoff-1',
            response: 'Member-visible update',
            session: { user: { branchId, id: staffId, role: 'staff', tenantId } },
          },
          { logAuditEvent: mocks.logAuditEvent }
        )
      ).resolves.toEqual({ code: 'UNAUTHORIZED', error: 'Unauthorized', success: false });

      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.db.select).not.toHaveBeenCalled();
      expect(mocks.db.update).not.toHaveBeenCalled();
      expect(mocks.db.insert).not.toHaveBeenCalled();
      expect(mocks.enqueue).not.toHaveBeenCalled();
      expect(mocks.logAuditEvent).not.toHaveBeenCalled();
    }
  );
});
