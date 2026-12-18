import { mocks, renderPage } from './_core.entry.shared.test-support';
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyDefaultMocks, queueItem, session } from './_core.entry.test-support';

describe('StaffSupportHandoffsPage', () => {
  beforeEach(() => {
    applyDefaultMocks(mocks);
  });

  it('refreshes public response detail after the assigned staff owner submits an update', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      {
        ...queueItem,
        staffId: 'staff-1',
        staffName: 'Staff One',
        status: 'accepted',
      },
    ]);
    mocks.getSupportHandoffDetail
      .mockResolvedValueOnce({
        acceptedAt: '2026-05-04T08:30:00.000Z',
        acceptedByName: 'Staff One',
        closedAt: null,
        closedByName: null,
        closeReason: null,
        contactPreference: 'phone',
        memberReply: {
          memberReply: null,
          memberReplyAt: null,
          memberReplyResponseVersion: null,
        },
        publicResponse: {
          publicResponse: 'Existing member-visible update',
          publicResponseAt: '2026-05-04T11:00:00.000Z',
          publicResponseVersion: 3,
        },
        reassignedAt: null,
        reassignedByName: null,
        reassignReason: null,
        source: 'member_help',
      })
      .mockResolvedValueOnce({
        acceptedAt: '2026-05-04T08:30:00.000Z',
        acceptedByName: 'Staff One',
        closedAt: null,
        closedByName: null,
        closeReason: null,
        contactPreference: 'phone',
        memberReply: {
          memberReply: null,
          memberReplyAt: null,
          memberReplyResponseVersion: null,
        },
        publicResponse: {
          publicResponse: 'Updated member-visible response',
          publicResponseAt: '2026-05-04T12:00:00.000Z',
          publicResponseVersion: 4,
        },
        reassignedAt: null,
        reassignedByName: null,
        reassignReason: null,
        source: 'member_help',
      });

    await renderPage();
    const toggle = screen.getByTestId('staff-support-handoff-detail-toggle');
    await act(async () => fireEvent.click(toggle));

    const input = screen.getByTestId('staff-support-handoff-public-response-input');
    mocks.routerRefresh.mockClear();
    fireEvent.change(input, { target: { value: 'Updated member-visible response' } });
    const form = screen.getByTestId('staff-support-handoff-public-response-form');
    await act(async () => fireEvent.submit(form));

    expect(mocks.updateSupportHandoffPublicResponse).toHaveBeenCalled();
    expect(mocks.getSupportHandoffDetail).toHaveBeenCalledTimes(2);
    expect(mocks.routerRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('staff-support-handoff-public-response-input')).toHaveValue(
      'Updated member-visible response'
    );
    const refreshedForm = screen.getByTestId('staff-support-handoff-public-response-form');
    expect(refreshedForm.querySelector('input[name="expectedVersion"]')).toHaveValue('4');
  });

  it('removes resolved rows from the needs-follow-up attention queue after staff response', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      {
        ...queueItem,
        needsFollowUp: true,
        publicResponseAt: '2026-05-04T11:00:00.000Z',
        staffId: 'staff-1',
        staffName: 'Staff One',
        status: 'accepted',
      },
    ]);
    mocks.getSupportHandoffDetail
      .mockResolvedValueOnce({
        acceptedAt: '2026-05-04T08:30:00.000Z',
        acceptedByName: 'Staff One',
        closedAt: null,
        closedByName: null,
        closeReason: null,
        contactPreference: 'phone',
        memberReply: {
          memberReply: 'Member reply awaiting staff.',
          memberReplyAt: '2026-05-04T11:10:00.000Z',
          memberReplyResponseVersion: 3,
        },
        publicResponse: {
          publicResponse: 'Existing member-visible update',
          publicResponseAt: '2026-05-04T11:00:00.000Z',
          publicResponseAcknowledged: true,
          publicResponseAcknowledgedAt: '2026-05-04T11:05:00.000Z',
          publicResponseAcknowledgedVersion: 3,
          publicResponseVersion: 3,
        },
        reassignedAt: null,
        reassignedByName: null,
        reassignReason: null,
        source: 'member_help',
      })
      .mockResolvedValueOnce({
        acceptedAt: '2026-05-04T08:30:00.000Z',
        acceptedByName: 'Staff One',
        closedAt: null,
        closedByName: null,
        closeReason: null,
        contactPreference: 'phone',
        memberReply: {
          memberReply: 'Member reply awaiting staff.',
          memberReplyAt: '2026-05-04T11:10:00.000Z',
          memberReplyResponseVersion: 3,
        },
        publicResponse: {
          publicResponse: 'Updated member-visible response',
          publicResponseAt: '2026-05-04T12:00:00.000Z',
          publicResponseAcknowledged: false,
          publicResponseAcknowledgedAt: null,
          publicResponseAcknowledgedVersion: null,
          publicResponseVersion: 4,
        },
        reassignedAt: null,
        reassignedByName: null,
        reassignReason: null,
        source: 'member_help',
      });

    await renderPage({ attention: 'needs_follow_up' });
    const toggle = screen.getByTestId('staff-support-handoff-detail-toggle');
    await act(async () => fireEvent.click(toggle));

    const input = screen.getByTestId('staff-support-handoff-public-response-input');
    fireEvent.change(input, { target: { value: 'Updated member-visible response' } });
    const form = screen.getByTestId('staff-support-handoff-public-response-form');
    await act(async () => fireEvent.submit(form));

    expect(mocks.updateSupportHandoffPublicResponse).toHaveBeenCalled();
    expect(screen.queryByTestId('staff-support-handoffs-row')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-support-handoffs-list')).toHaveFocus();
  });

  it('keeps focus held outside the queue when a resolved attention row leaves it', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      {
        ...queueItem,
        needsFollowUp: true,
        staffId: 'staff-1',
        staffName: 'Staff One',
        status: 'accepted',
      },
    ]);

    await renderPage({ attention: 'needs_follow_up' });
    const list = screen.getByRole('region', { name: 'title' });
    // A named <section> (S6819), not a generic element given role="region".
    expect(list.tagName).toBe('SECTION');
    expect(list).not.toHaveAttribute('role');
    expect(list).toHaveAttribute('tabindex', '-1');
    await act(() => {
      fireEvent.click(screen.getByTestId('staff-support-handoff-detail-toggle'));
    });
    fireEvent.change(screen.getByTestId('staff-support-handoff-public-response-input'), {
      target: { value: 'Member-visible response' },
    });
    const search = screen.getByTestId('staff-support-handoffs-search-input');
    search.focus();
    await act(() => {
      fireEvent.submit(screen.getByTestId('staff-support-handoff-public-response-form'));
    });

    expect(mocks.updateSupportHandoffPublicResponse).toHaveBeenCalled();
    expect(screen.queryByTestId('staff-support-handoffs-row')).not.toBeInTheDocument();
    expect(search).toHaveFocus();
    expect(list).not.toHaveFocus();
  });

  it('keeps the empty queue state inside the labelled list region', async () => {
    mocks.getQueue.mockResolvedValueOnce([]);

    await renderPage();

    const empty = screen.getByTestId('staff-support-handoffs-empty');
    expect(screen.getByRole('region', { name: 'title' })).toContainElement(empty);
    expect(empty).toHaveTextContent('empty');
    expect(screen.queryByTestId('staff-support-handoffs-row')).not.toBeInTheDocument();
  });

  it('hides reassignment for accepted handoffs owned by another staff member', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      {
        ...queueItem,
        staffId: 'staff-2',
        staffName: 'Staff Two',
        status: 'accepted',
      },
    ]);

    await renderPage();

    expect(screen.queryByTestId('staff-support-handoff-reassign-form')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-support-handoff-close-form')).not.toBeInTheDocument();
  });

  it('renders branch manager access as read-only while keeping branch scope', async () => {
    mocks.getSessionSafe.mockResolvedValue(session('branch_manager'));

    await renderPage();

    expect(screen.getByTestId('staff-support-handoffs-readonly-notice')).toBeVisible();
    expect(screen.getByTestId('staff-support-handoff-readonly')).toBeVisible();
    expect(screen.getByTestId('staff-support-handoff-detail-toggle')).toBeVisible();
    expect(screen.queryByTestId('staff-support-handoff-accept-form')).not.toBeInTheDocument();
    expect(mocks.getQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        branchId: 'branch-1',
        viewerRole: 'branch_manager',
      })
    );
    expect(mocks.findManyStaff).not.toHaveBeenCalled();
  });

  it('fails closed when staff support queue has no branch scope', async () => {
    mocks.getSessionSafe.mockResolvedValue({
      user: {
        branchId: null,
        id: 'staff-1',
        role: 'staff',
        tenantId: 'tenant-1',
      },
    });
    mocks.findStaffBranch.mockResolvedValue(null);

    await expect(renderPage()).rejects.toThrow('notFound');
    expect(mocks.getQueue).not.toHaveBeenCalled();
  });
});
