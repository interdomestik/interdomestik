import { mocks, renderPage } from './_core.entry.shared.test-support';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyDefaultMocks, queueItem, session } from './_core.entry.test-support';

const BADGE_NAME = 'table.needs_follow_up: detail.expand';

function followUpRow(id: string, subject: string) {
  return {
    ...queueItem,
    id,
    needsFollowUp: true,
    publicResponseAt: '2026-05-04T11:00:00.000Z',
    staffId: 'staff-1',
    staffName: 'Staff One',
    status: 'accepted',
    subject,
  };
}

function expectNoDetailReadOrWrite() {
  expect(screen.queryByTestId('staff-support-handoff-detail-panel')).not.toBeInTheDocument();
  expect(mocks.getSupportHandoffDetail).not.toHaveBeenCalled();
  expect(mocks.updateSupportHandoffPublicResponse).not.toHaveBeenCalled();
  expect(mocks.acceptSupportHandoff).not.toHaveBeenCalled();
  expect(mocks.reassignSupportHandoff).not.toHaveBeenCalled();
  expect(mocks.closeSupportHandoff).not.toHaveBeenCalled();
}

describe('StaffSupportHandoffsPage follow-up badge focus', () => {
  beforeEach(() => {
    applyDefaultMocks(mocks);
  });

  it('moves focus from the second follow-up badge to the detail control of that same row', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      followUpRow('handoff-1', 'First follow-up'),
      followUpRow('handoff-2', 'Second follow-up'),
    ]);
    await renderPage({ attention: 'needs_follow_up' });
    const user = userEvent.setup();
    const [firstRow, secondRow] = screen.getAllByTestId('staff-support-handoffs-row');
    const secondBadge = within(secondRow).getByRole('button', { name: BADGE_NAME });
    const secondToggle = within(secondRow).getByTestId('staff-support-handoff-detail-toggle');
    const firstToggle = within(firstRow).getByTestId('staff-support-handoff-detail-toggle');

    expect(screen.getAllByTestId('staff-support-handoff-needs-follow-up-badge')).toHaveLength(2);
    expect(within(secondRow).getByTestId('staff-support-handoff-needs-follow-up-badge')).toBe(
      secondBadge
    );
    expect(secondBadge).toHaveTextContent('table.needs_follow_up');

    secondBadge.focus();
    await user.keyboard('{Enter}');

    expect(secondToggle).toHaveFocus();
    expect(firstToggle).not.toHaveFocus();
    expect(secondToggle).toHaveAttribute('aria-expanded', 'false');
    expectNoDetailReadOrWrite();

    fireEvent.click(within(firstRow).getByRole('button', { name: BADGE_NAME }));

    expect(firstToggle).toHaveFocus();
    expectNoDetailReadOrWrite();
  });

  it('keeps the read-only branch manager badge pointed at its own row detail control', async () => {
    mocks.getSessionSafe.mockResolvedValue(session('branch_manager'));
    mocks.getQueue.mockResolvedValueOnce([
      followUpRow('handoff-1', 'First follow-up'),
      followUpRow('handoff-2', 'Second follow-up'),
    ]);
    await renderPage({ attention: 'needs_follow_up' });
    const secondRow = screen.getAllByTestId('staff-support-handoffs-row')[1];

    fireEvent.click(within(secondRow).getByRole('button', { name: BADGE_NAME }));

    expect(within(secondRow).getByTestId('staff-support-handoff-detail-toggle')).toHaveFocus();
    expectNoDetailReadOrWrite();
  });

  it('renders no follow-up action for a row that does not need follow-up', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      followUpRow('handoff-1', 'First follow-up'),
      { ...queueItem, id: 'handoff-2', subject: 'Ordinary request' },
    ]);
    await renderPage();
    const [firstRow, secondRow] = screen.getAllByTestId('staff-support-handoffs-row');

    expect(within(firstRow).getByRole('button', { name: BADGE_NAME })).toBeVisible();
    expect(
      within(secondRow).queryByTestId('staff-support-handoff-needs-follow-up-badge')
    ).not.toBeInTheDocument();
    expect(within(secondRow).queryByRole('button', { name: BADGE_NAME })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: BADGE_NAME })).toHaveLength(1);
  });

  it('names the hide action on the badge once the details of that row are open', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      followUpRow('handoff-1', 'First follow-up'),
      followUpRow('handoff-2', 'Second follow-up'),
    ]);
    await renderPage({ attention: 'needs_follow_up' });
    const [firstRow, secondRow] = screen.getAllByTestId('staff-support-handoffs-row');
    const secondToggle = within(secondRow).getByTestId('staff-support-handoff-detail-toggle');
    await act(() => {
      fireEvent.click(secondToggle);
    });

    expect(secondToggle).toHaveAttribute('aria-expanded', 'true');
    const openBadge = within(secondRow).getByTestId('staff-support-handoff-needs-follow-up-badge');
    expect(openBadge).toHaveAccessibleName('table.needs_follow_up: detail.collapse');
    expect(within(firstRow).getByRole('button', { name: BADGE_NAME })).toBeVisible();

    fireEvent.click(openBadge);
    expect(secondToggle).toHaveFocus();
    expect(secondToggle).toHaveAttribute('aria-expanded', 'true');
  });
});
