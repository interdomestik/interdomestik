import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { readOfficeContactPage } from './page-contact-mock';
import { hoisted, renderPage } from './page-test-support';

describe('staff claim contact request entry', () => {
  it('loads the member contact panel with the staff claim authority', async () => {
    readOfficeContactPage.mockResolvedValueOnce({ requests: [], nextCursor: null });

    await renderPage('sq');

    expect(readOfficeContactPage).toHaveBeenLastCalledWith(hoisted.current.authority, 'claim-1');
    expect(screen.getByTestId('office-agent-contact-panel')).toHaveAttribute(
      'data-case',
      'claim-1'
    );
  });

  it('does not load the member contact panel for the unassigned colleague', async () => {
    const callsBefore = readOfficeContactPage.mock.calls.length;
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, staffId: 'other-staff' },
    });

    await renderPage();

    expect(readOfficeContactPage.mock.calls).toHaveLength(callsBefore);
    expect(screen.queryByTestId('office-agent-contact-panel')).not.toBeInTheDocument();
  });
  it('shows branch managers only their admitted contact panel alongside read-only case content', async () => {
    readOfficeContactPage.mockResolvedValueOnce({ requests: [], nextCursor: null });
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, status: 'verification', staffId: 'manager-1' },
    });
    hoisted.getSessionMock.mockResolvedValueOnce({
      user: {
        id: 'manager-1',
        tenantId: 'tenant-ks',
        role: 'branch_manager',
        branchId: 'branch-a',
      },
    });

    await renderPage('en');

    expect(screen.getByTestId('staff-claim-readonly-notice')).toBeInTheDocument();
    expect(readOfficeContactPage).toHaveBeenLastCalledWith(hoisted.current.authority, 'claim-1');
    expect(screen.getByTestId('office-agent-contact-panel')).toBeInTheDocument();
    expect(hoisted.getPublicStatusHistoryCoreMock).not.toHaveBeenCalled();
    expect(hoisted.claimActionPanelMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('claim-message-summary')).toBeInTheDocument();
    expect(screen.queryByTestId('staff-claim-detail-note')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claim-messaging-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claim-action-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-information-request-form')).not.toBeInTheDocument();
  });
});
