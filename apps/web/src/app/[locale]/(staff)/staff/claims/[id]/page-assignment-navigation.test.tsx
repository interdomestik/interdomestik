import { describe, expect, it } from 'vitest';
import { hoisted, renderPage } from './page-test-support';

describe('staff detail assignment navigation hint', () => {
  it.each([
    ['sq', null, '/sq/staff/claims'],
    ['mk', null, '/mk/staff/claims'],
    ['sq', 'branch-a', undefined],
  ] as const)(
    'uses the authorized session branch for %s (%s)',
    async (locale, branchId, expected) => {
      hoisted.getSessionMock.mockResolvedValueOnce({
        user: {
          id: 'staff-1',
          tenantId: 'tenant-ks',
          role: 'staff',
          branchId,
        },
      });
      await renderPage(locale);

      expect(hoisted.claimActionPanelMock).toHaveBeenCalledWith(
        expect.objectContaining({ assignmentExitHref: expected, staffId: 'staff-1' })
      );
    }
  );
});
