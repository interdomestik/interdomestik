import './page-vehicle-mocks.setup';
import { fireEvent, screen, waitFor } from '@testing-library/react';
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
    const entry = screen.getByTestId('staff-claim-messages-entry');
    const section = screen.getByTestId('staff-claim-detail-messaging');
    const original = location.href;
    try {
      fireEvent.click(entry);
      expect(section).toHaveFocus();
      entry.focus();
      fireEvent.click(entry);
      expect(section).toHaveFocus();
      history.replaceState(history.state, '', original);
      expect(fireEvent.click(messagesLink()!)).toBe(true);
      await waitFor(() => expect(location.hash).toBe('#staff-claim-messages'));
    } finally {
      history.replaceState(history.state, '', original);
    }
  });

  it('offers the existing Late facet from an admitted staff case', async () => {
    await mockClaimOnce({ status: 'verification' });
    await renderWorkspacePage('en');

    expect(screen.getByTestId('staff-claim-late-link')).toHaveAttribute(
      'href',
      '/en/staff/claims?view=late'
    );
    const overdue = screen.getByRole('link', { name: 'View overdue cases' });
    const back = screen.getByTestId('staff-claim-workspace-back');
    expect(back.parentElement).toContainElement(overdue);
  });

  it('opens and focuses the requested disclosure on a deep link', async () => {
    const original = location.href;
    history.replaceState(null, '', '#staff-claim-requests');
    try {
      await mockClaimOnce({ status: 'verification' });
      await renderWorkspacePage('en');

      const requests = document.getElementById('staff-claim-requests');
      expect(requests?.closest('details')).toHaveAttribute('open');
      await waitFor(() => expect(requests).toHaveFocus());
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it('offers no Messages shortcut in a draft', async () => {
    await mockClaimOnce({ status: 'draft' });
    await renderWorkspacePage('en');

    expect(messagesLink()).toBeUndefined();
    expect(screen.queryByTestId('staff-claim-messages-entry')).not.toBeInTheDocument();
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
    expect(screen.queryByTestId('staff-claim-messages-entry')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claim-late-link')).not.toBeInTheDocument();
    expect(document.getElementById('staff-claim-messages')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My branch' })).toHaveAttribute(
      'href',
      '/en/admin/branches/branch-a'
    );
  });
});
