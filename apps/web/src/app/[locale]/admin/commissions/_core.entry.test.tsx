import { commission, intl } from './_core.entry.test-support';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import AdminCommissionsPage from './_core.entry';

describe('Admin commissions page', () => {
  it.each([
    ['sq', '25,00\u00a0€', '20.03.2026'],
    ['mk', '25,00\u00a0€', '20.03.2026'],
    ['en', '€25.00', '03/20/2026'],
  ])('shows amounts and dates in the page language %s', async (locale, amount, date) => {
    intl.locale = locale;
    render(<AdminCommissionsPage />);
    const row = await screen.findByTestId('commission-row-commission-1');
    expect(row).toHaveTextContent(date);
    expect(row.textContent).toContain(amount);
    // The totals above the list: 25 pending, and 35 pending and approved together.
    const exact = { normalizer: (text: string) => text };
    expect(screen.getAllByText(amount, exact)).toHaveLength(2);
    expect(screen.getByText(amount.replace('25', '35'), exact)).toBeInTheDocument();
  });

  it('announces a refused commission read without reporting an empty commission list', async () => {
    const commissionsAdmin = await import('@/actions/commissions.admin');
    vi.mocked(commissionsAdmin.getAllCommissions).mockResolvedValueOnce({
      success: false,
      error: 'Access denied',
    });

    render(<AdminCommissionsPage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The list could not be loaded.');
    expect(alert).not.toHaveTextContent('Access denied');
    expect(screen.queryByText('commissions.empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('commission-select-commission-1')).not.toBeInTheDocument();
    expect(screen.getByText(/Reward reward-1/i)).toBeInTheDocument();
    expect(screen.getByTestId('bulk-approve-commissions')).toBeDisabled();
  });

  it('keeps stale rows read-only, then bulk approves only pending rows still visible after retry', async () => {
    const { getAllCommissions, updateCommissionStatus, bulkApproveCommissions } =
      await import('@/actions/commissions.admin');
    vi.mocked(getAllCommissions)
      .mockResolvedValueOnce({
        success: true,
        data: [commission, { ...commission, id: 'removed' }, { ...commission, id: 'updated' }],
      })
      .mockResolvedValueOnce({ success: false, error: 'Failed to fetch commissions' });
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

    render(<AdminCommissionsPage />);
    fireEvent.click(await screen.findByTestId('commission-select-commission-1'));
    fireEvent.click(screen.getByTestId('commission-select-removed'));
    const changedRow = screen.getByTestId('commission-row-updated');
    fireEvent.change(within(changedRow).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('staleAfterReadFailure');
    expect(changedRow).toBeVisible();
    expect(within(changedRow).getByRole('textbox')).toBeDisabled();
    expect(screen.getByTestId('commission-select-removed')).toBeDisabled();
    const bulk = screen.getByTestId('bulk-approve-commissions');
    expect(bulk).toBeDisabled();
    fireEvent.click(bulk);
    expect(bulkApproveCommissions).not.toHaveBeenCalled();

    const retry = screen.getByRole('button', { name: 'retry' });
    retry.focus();
    await userEvent.setup().keyboard('{Enter}');
    await waitFor(() => expect(bulk).toBeEnabled());
    expect(screen.getByRole('heading', { name: 'All Commissions' })).toHaveFocus();
    expect(screen.queryByTestId('commission-row-removed')).not.toBeInTheDocument();
    fireEvent.click(bulk);
    expect(bulkApproveCommissions).toHaveBeenCalledExactlyOnceWith(['commission-1']);
  });

  it.each(['Unauthorized', 'Admin or staff access required'])(
    'clears previously visible rows when a reload returns %s',
    async error => {
      const { getAllCommissions, updateCommissionStatus, bulkApproveCommissions } =
        await import('@/actions/commissions.admin');
      vi.mocked(getAllCommissions).mockResolvedValueOnce({ success: true, data: [commission] });
      vi.mocked(getAllCommissions).mockResolvedValueOnce({ success: false, error });
      vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

      render(<AdminCommissionsPage />);
      const row = await screen.findByTestId('commission-row-commission-1');
      fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

      // The page says it in its own language; the server's English diagnostics stay out.
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('The list could not be loaded.');
      expect(alert).not.toHaveTextContent(error);
      expect(row).not.toBeInTheDocument();
      expect(screen.getByTestId('bulk-approve-commissions')).toBeDisabled();
      expect(bulkApproveCommissions).not.toHaveBeenCalled();
    }
  );

  it('clears commission rows when the read rejects after a successful row change', async () => {
    const { getAllCommissions, updateCommissionStatus, bulkApproveCommissions } =
      await import('@/actions/commissions.admin');
    vi.mocked(getAllCommissions)
      .mockResolvedValueOnce({
        success: true,
        data: [commission, { ...commission, id: 'updated' }],
      })
      .mockRejectedValueOnce(new Error('Connection lost'));
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

    render(<AdminCommissionsPage />);
    fireEvent.click(await screen.findByTestId('commission-select-commission-1'));
    const bulk = screen.getByTestId('bulk-approve-commissions');
    expect(bulk).toBeEnabled();
    const changedRow = screen.getByTestId('commission-row-updated');
    fireEvent.change(within(changedRow).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent(/^The list could not be loaded\.$/);
    expect(screen.queryByTestId('commission-row-commission-1')).not.toBeInTheDocument();
    expect(changedRow).not.toBeInTheDocument();
    expect(bulk).toBeDisabled();
    expect(screen.getByRole('button', { name: 'retry' })).toBeEnabled();
    expect(updateCommissionStatus).toHaveBeenCalledExactlyOnceWith('updated', 'approved');
    expect(bulkApproveCommissions).not.toHaveBeenCalled();
  });

  it('keeps the rows while a row change reloads and announces the reload once', async () => {
    const { getAllCommissions, updateCommissionStatus } =
      await import('@/actions/commissions.admin');
    const { listMemberReferralRewards } = await import('@/actions/member-referrals');
    // An empty reward list must not turn into a second loading block during the reload.
    vi.mocked(listMemberReferralRewards).mockResolvedValue({ success: true, data: [] });
    let finishReload!: (value: Awaited<ReturnType<typeof getAllCommissions>>) => void;
    vi.mocked(getAllCommissions)
      .mockResolvedValueOnce({ success: true, data: [commission] })
      .mockReturnValueOnce(new Promise(resolve => (finishReload = resolve)));
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

    render(<AdminCommissionsPage />);
    const row = await screen.findByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByText('loading')).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByText('common.loading')).not.toBeInTheDocument();
    expect(row).toBeVisible();
    expect(screen.getByTestId('bulk-approve-commissions')).toBeDisabled();

    await act(() => {
      finishReload({ success: true, data: [commission] });
      return Promise.resolve();
    });
    expect(screen.queryByText('loading')).not.toBeInTheDocument();
  });

  it('ignores an older commission response that arrives after the latest read', async () => {
    const { getAllCommissions } = await import('@/actions/commissions.admin');
    let finishOlderRead!: (value: Awaited<ReturnType<typeof getAllCommissions>>) => void;
    const olderRead = new Promise<Awaited<ReturnType<typeof getAllCommissions>>>(resolve => {
      finishOlderRead = resolve;
    });
    vi.mocked(getAllCommissions).mockReturnValueOnce(olderRead);

    render(
      <StrictMode>
        <AdminCommissionsPage />
      </StrictMode>
    );

    expect(await screen.findByTestId('commission-row-commission-1')).toBeVisible();
    await act(() => {
      finishOlderRead({ success: true, data: [{ ...commission, id: 'older' }] });
      return olderRead;
    });
    expect(screen.getByTestId('commission-row-commission-1')).toBeVisible();
    expect(screen.queryByTestId('commission-row-older')).not.toBeInTheDocument();
  });

  it('shows a deterministic enterprise-control violation when bulk approval is blocked', async () => {
    const commissionsAdmin = await import('@/actions/commissions.admin');
    vi.mocked(commissionsAdmin.bulkApproveCommissions).mockResolvedValueOnce({
      success: false,
      error:
        'FINANCE_BATCH_PAYABILITY_BLOCKED: One or more commissions are not payable under enterprise controls: commission-1',
      violation: {
        control: 'finance',
        code: 'FINANCE_BATCH_PAYABILITY_BLOCKED',
        detail: 'One or more commissions are not payable under enterprise controls: commission-1',
        recoverable: false,
        entityIds: ['commission-1'],
      },
    });

    render(<AdminCommissionsPage />);

    expect(await screen.findByTestId('commission-select-commission-1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('commission-select-commission-1'));
    fireEvent.click(screen.getByTestId('bulk-approve-commissions'));

    await waitFor(() => {
      expect(commissionsAdmin.bulkApproveCommissions).toHaveBeenCalledWith(['commission-1']);
      expect(screen.getByTestId('commission-control-violation')).toHaveTextContent('commission-1');
      expect(screen.getByRole('alert')).toHaveTextContent('FINANCE_BATCH_PAYABILITY_BLOCKED');
    });
  });

  it('names a change without an answer as unknown and reads the list again', async () => {
    const { getAllCommissions, updateCommissionStatus } =
      await import('@/actions/commissions.admin');
    vi.mocked(getAllCommissions).mockClear();
    vi.mocked(updateCommissionStatus).mockRejectedValueOnce(new Error('lost'));

    render(<AdminCommissionsPage />);
    const row = await screen.findByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('commissions.action_unconfirmed');
    await waitFor(() => expect(getAllCommissions).toHaveBeenCalledTimes(2));
  });

  it('reads the list again after a refused change, so no row shows an old state', async () => {
    const { getAllCommissions, updateCommissionStatus } =
      await import('@/actions/commissions.admin');
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: false, error: 'refused' });
    vi.mocked(getAllCommissions)
      .mockResolvedValueOnce({ success: true, data: [commission] })
      .mockResolvedValueOnce({ success: true, data: [{ ...commission, status: 'void' }] });
    render(<AdminCommissionsPage />);
    const row = await screen.findByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('refused');
    await waitFor(() => expect(within(row).getByRole('textbox')).toHaveValue('void'));
    expect(screen.getByTestId('commission-select-commission-1')).toBeDisabled();
  });
});
