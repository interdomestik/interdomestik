import { describe, expect, it } from 'vitest';
import { hoisted, renderPage } from './page-test-support';

describe('StaffClaimDetailsPage no-fee evidence', () => {
  it('reads no-fee reason and date for the assignee and hands them to the panel', async () => {
    const recorded = { reasonCode: 'no_recovery', documentedAt: '2026-12-01T10:00:00.000Z' };
    hoisted.readNoFeeEvidenceMock.mockClear();
    hoisted.claimActionPanelMock.mockClear();
    hoisted.readNoFeeEvidenceMock.mockResolvedValueOnce(recorded);

    await renderPage('en');

    expect(hoisted.readNoFeeEvidenceMock).toHaveBeenCalledExactlyOnceWith(
      hoisted.current.authority,
      'claim-1'
    );
    expect(hoisted.claimActionPanelMock).toHaveBeenCalledWith(
      expect.objectContaining({ noFeeEvidence: recorded })
    );
  });

  it.each([
    ['another staff member', 'staff', 'other-staff'],
    ['a branch manager', 'branch_manager', 'staff-1'],
  ])('issues no no-fee read for %s', async (_label, role, assignee) => {
    hoisted.readNoFeeEvidenceMock.mockClear();
    hoisted.claimActionPanelMock.mockClear();
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, staffId: assignee },
    });
    hoisted.getSessionMock.mockResolvedValueOnce({
      user: { id: 'staff-1', tenantId: 'tenant-ks', role, branchId: 'branch-a' },
    });

    await renderPage('en');

    expect(hoisted.readNoFeeEvidenceMock).not.toHaveBeenCalled();
    if (role === 'staff') {
      expect(hoisted.claimActionPanelMock).toHaveBeenCalledWith(
        expect.objectContaining({ noFeeEvidence: null })
      );
    } else {
      expect(hoisted.claimActionPanelMock).not.toHaveBeenCalled();
    }
  });
});
