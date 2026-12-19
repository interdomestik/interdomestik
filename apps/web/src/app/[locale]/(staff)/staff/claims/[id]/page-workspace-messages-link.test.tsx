import './page-vehicle-mocks.setup';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { hoisted, mockClaimOnce, renderWorkspacePage } from './page-workspace-test-support';

vi.unmock('next-intl');

const messagesLink = () =>
  screen
    .queryAllByTestId('staff-claim-workspace-nav-link')
    .find(link => link.dataset.section === 'staff-claim-messages');

// 1a n14: the staff case jumps to the conversation of the same case.
describe('staff claim workspace link to the case conversation', () => {
  it('links the workspace nav to the mounted conversation section', async () => {
    await mockClaimOnce({ status: 'verification' });
    await renderWorkspacePage('en');

    expect(messagesLink()).toHaveAttribute('href', '#staff-claim-messages');
    expect(document.getElementById('staff-claim-messages')).toBeInTheDocument();
  });

  it('gives a branch manager neither the link nor the conversation', async () => {
    hoisted.getSessionMock.mockResolvedValueOnce({
      user: {
        id: 'manager-1',
        tenantId: 'tenant-ks',
        role: 'branch_manager',
        branchId: 'branch-a',
      },
    });
    await mockClaimOnce({ status: 'verification' });
    await renderWorkspacePage('en');

    expect(messagesLink()).toBeUndefined();
    expect(document.getElementById('staff-claim-messages')).not.toBeInTheDocument();
  });
});
