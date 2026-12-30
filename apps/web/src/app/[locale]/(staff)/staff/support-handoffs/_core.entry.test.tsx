import { mocks, renderPage } from './_core.entry.shared.test-support';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyDefaultMocks, queueItem } from './_core.entry.test-support';

describe('StaffSupportHandoffsPage', () => {
  beforeEach(() => {
    applyDefaultMocks(mocks);
  });

  it('renders the staff receiving queue with optimistic accept controls', async () => {
    await renderPage();

    expect(screen.getByTestId('staff-page-ready')).toBeVisible();
    expect(screen.getByTestId('staff-support-handoffs-queue')).toBeVisible();
    expect(screen.getByText('Help with submitted claim')).toBeVisible();
    expect(screen.getByTestId('staff-support-handoff-accept-form')).toBeVisible();
    expect(screen.getByDisplayValue('4')).toHaveAttribute('name', 'expectedVersion');
    expect(screen.queryByTestId('staff-support-handoff-readonly')).not.toBeInTheDocument();
  });

  it.each([
    ['sq', '3.5.2026'],
    ['mk', '3.5.2026 г.'],
  ])('keeps the localized handoff date in the pilot time zone (%s)', async (locale, date) => {
    mocks.getQueue.mockResolvedValueOnce([{ ...queueItem, createdAt: '2026-05-02T22:30:00.000Z' }]);

    await renderPage({}, locale);

    const row = within(screen.getByTestId('staff-support-handoffs-row'));
    expect(row.getByText(date)).toBeVisible();
  });

  it('keeps search and active filters behind a closed phone disclosure', async () => {
    await renderPage({ assigned: 'mine', search: 'Arta Berisha', attention: 'needs_follow_up' });

    const toggle = screen.getByTestId('staff-support-handoffs-filter-toggle');
    const filters = screen.getByTestId('staff-support-handoffs-filters');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('3');
    expect(toggle).toHaveAttribute('aria-controls', filters.id);
    expect(toggle.compareDocumentPosition(screen.getByTestId('staff-support-handoffs-queue'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('staff-support-handoffs-search-input')).toHaveValue('Arta Berisha');
    expect(screen.getByTestId('staff-support-handoffs-search-form')).toHaveAttribute(
      'action',
      '/en/staff/support-handoffs'
    );
  });

  it('renders the empty list while keeping the phone filters available', async () => {
    mocks.getQueue.mockResolvedValueOnce([]);
    await renderPage({ search: 'Driton Gashi' });

    expect(screen.getByTestId('staff-support-handoffs-empty')).toBeVisible();
    expect(screen.queryByTestId('staff-support-handoffs-row')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-support-handoffs-filter-toggle')).toHaveTextContent('1');
  });

  it('propagates a failed queue read to the existing error boundary', async () => {
    mocks.getQueue.mockRejectedValueOnce(new Error('handoff queue read failed'));

    await expect(renderPage()).rejects.toThrow('handoff queue read failed');
    expect(screen.queryByTestId('staff-support-handoffs-empty')).not.toBeInTheDocument();
  });

  it('loads and renders detail context on demand for staff', async () => {
    await renderPage();

    expect(screen.getByTestId('staff-support-handoff-detail-toggle').parentElement).toHaveAttribute(
      'data-hydrated',
      'true'
    );
    expect(mocks.getSupportHandoffDetail).not.toHaveBeenCalled();
    const toggle = screen.getByTestId('staff-support-handoff-detail-toggle');
    await act(() => {
      fireEvent.click(toggle);
      return Promise.resolve();
    });

    expect(mocks.getSupportHandoffDetail).toHaveBeenCalledWith('handoff-1');
    expect(screen.getByTestId('staff-support-handoff-detail-panel')).toBeVisible();
    expect(screen.getByTestId('staff-support-handoff-contact-preference')).toHaveTextContent(
      'detail.contact_preference_phone'
    );
    expect(screen.getByTestId('staff-support-handoff-source')).toHaveTextContent(
      'detail.source_member_help'
    );
    expect(screen.getByTestId('staff-support-handoff-full-message')).toHaveTextContent(
      'The member needs staff support.'
    );
    expect(screen.getByTestId('staff-support-handoff-lifecycle-created')).toHaveTextContent(
      'detail.lifecycle_created'
    );
  });

  it('renders claim-detail source labels in the expanded detail panel', async () => {
    mocks.getSupportHandoffDetail.mockResolvedValueOnce({
      acceptedAt: null,
      acceptedByName: null,
      closedAt: null,
      closedByName: null,
      closeReason: null,
      contactPreference: 'staff_reply',
      memberReply: {
        memberReply: null,
        memberReplyAt: null,
        memberReplyResponseVersion: null,
      },
      publicResponse: {
        publicResponse: null,
        publicResponseAt: null,
        publicResponseVersion: 0,
      },
      reassignedAt: null,
      reassignedByName: null,
      reassignReason: null,
      source: 'member_claim_detail',
    });

    await renderPage();

    const toggle = screen.getByTestId('staff-support-handoff-detail-toggle');
    await act(() => {
      fireEvent.click(toggle);
      return Promise.resolve();
    });

    expect(screen.getByTestId('staff-support-handoff-source')).toHaveTextContent(
      'detail.source_claim_detail'
    );
  });

  it('shows reassignment only for accepted handoffs owned by the current staff member', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      {
        ...queueItem,
        staffId: 'staff-1',
        staffName: 'Staff One',
        status: 'accepted',
      },
    ]);

    await renderPage();

    expect(screen.getByTestId('staff-support-handoff-reassign-form')).toBeVisible();
    expect(screen.getByTestId('staff-support-handoff-close-form')).toBeVisible();
  });

  it('shows a public response badge when a member-visible update exists', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      {
        ...queueItem,
        publicResponseAt: '2026-05-04T11:00:00.000Z',
      },
    ]);

    await renderPage();

    expect(screen.getByTestId('staff-support-handoff-public-response-badge')).toHaveTextContent(
      'table.public_response_sent'
    );
  });

  it('passes the needs-follow-up attention filter into the staff queue', async () => {
    await renderPage({ attention: 'needs_follow_up' });

    expect(mocks.getQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        attention: 'needs_follow_up',
        status: 'accepted',
      })
    );
    expect(screen.getByTestId('staff-support-handoffs-attention-filters')).toHaveTextContent(
      'filters.attention.needs_follow_up'
    );
    expect(screen.getByText('filters.attention.needs_follow_up')).toHaveAttribute(
      'href',
      '/staff/support-handoffs?attention=needs_follow_up&status=accepted'
    );
  });

  it('clamps needs-follow-up attention to accepted status even with conflicting params', async () => {
    await renderPage({ attention: 'needs_follow_up', status: 'closed' });

    expect(mocks.getQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        attention: 'needs_follow_up',
        status: 'accepted',
      })
    );
    expect(screen.getByText('status.accepted')).toHaveAttribute(
      'href',
      '/staff/support-handoffs?attention=needs_follow_up&status=accepted'
    );
    expect(screen.queryByText('status.closed')).not.toBeInTheDocument();
  });

  it('shows a staff follow-up attention badge for current-cycle member replies', async () => {
    mocks.getQueue.mockResolvedValueOnce([
      {
        ...queueItem,
        needsFollowUp: true,
        publicResponseAt: '2026-05-04T11:00:00.000Z',
      },
    ]);

    await renderPage();

    expect(screen.getByTestId('staff-support-handoff-needs-follow-up-badge')).toHaveTextContent(
      'table.needs_follow_up'
    );
  });
});
