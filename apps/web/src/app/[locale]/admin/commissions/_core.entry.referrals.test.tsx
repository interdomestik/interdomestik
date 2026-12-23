import { intl } from './_core.entry.test-support';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AdminCommissionsPage from './_core.entry';

describe('Admin commission referral settings and rewards', () => {
  it('renders referral settings and rewards alongside commissions', async () => {
    render(<AdminCommissionsPage />);

    expect(await screen.findByText('Commission Management')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Member Referral Program Settings')).toBeInTheDocument();
      expect(screen.getByText('Member Referral Rewards')).toBeInTheDocument();
      expect(screen.getByDisplayValue('750')).toBeInTheDocument();
      expect(screen.getByText(/Reward reward-1/i)).toBeInTheDocument();
      expect(screen.getByText('All Commissions')).toBeInTheDocument();
    });
  });

  it('formats German reward amounts with the German Intl locale', async () => {
    intl.locale = 'de';
    render(<AdminCommissionsPage />);

    expect(await screen.findByText(/Reward reward-1\S* • 7,50\s€/u)).toBeInTheDocument();
  });

  it('shows the last good rewards with disabled status controls until a retry succeeds', async () => {
    const { listMemberReferralRewards, updateMemberReferralRewardStatus } =
      await import('@/actions/member-referrals');
    const readRewards = vi.mocked(listMemberReferralRewards);
    const successfulRead = readRewards.getMockImplementation()!;
    readRewards
      .mockImplementationOnce(successfulRead)
      .mockResolvedValueOnce({ success: false, error: 'Failed to list referral rewards' });
    vi.mocked(updateMemberReferralRewardStatus).mockImplementationOnce(async () => {
      const result = await successfulRead();
      if (!result.success) return result;
      return { success: true, data: { ...result.data[0], status: 'approved' } };
    });

    render(<AdminCommissionsPage />);
    const rewardLabel = await screen.findByText(/Reward reward-1/i);
    const row = within(rewardLabel.parentElement!.parentElement!);
    const status = row.getByRole('textbox', { name: 'Select value' });
    fireEvent.change(status, { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('staleAfterReadFailure');
    expect(rewardLabel).toBeVisible();
    expect(status).toBeDisabled();

    const retry = screen.getByRole('button', { name: 'retry' });
    retry.focus();
    await userEvent.setup().keyboard('{Enter}');
    await waitFor(() => expect(status).toBeEnabled());
    expect(screen.getByRole('heading', { name: 'Member Referral Rewards' })).toHaveFocus();
    expect(updateMemberReferralRewardStatus).toHaveBeenCalledExactlyOnceWith(
      'reward-1234',
      'approved'
    );
  });

  it('clears reward rows when the read rejects after a successful row change', async () => {
    const { listMemberReferralRewards, updateMemberReferralRewardStatus } =
      await import('@/actions/member-referrals');
    const readRewards = vi.mocked(listMemberReferralRewards);
    const successfulRead = readRewards.getMockImplementation()!;
    readRewards
      .mockImplementationOnce(successfulRead)
      .mockRejectedValueOnce(new Error('Connection lost'));
    vi.mocked(updateMemberReferralRewardStatus).mockImplementationOnce(async () => {
      const result = await successfulRead();
      if (!result.success) return result;
      return { success: true, data: { ...result.data[0], status: 'approved' } };
    });

    render(<AdminCommissionsPage />);
    const rewardLabel = await screen.findByText(/Reward reward-1/i);
    const row = within(rewardLabel.parentElement!.parentElement!);
    fireEvent.change(row.getByRole('textbox', { name: 'Select value' }), {
      target: { value: 'approved' },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/^The list could not be loaded\.$/);
    expect(rewardLabel).not.toBeInTheDocument();
    expect(screen.getByTestId('bulk-approve-commissions')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'retry' })).toBeEnabled();
    expect(updateMemberReferralRewardStatus).toHaveBeenCalledExactlyOnceWith(
      'reward-1234',
      'approved'
    );
  });

  it('submits percent referral settings with a null fixed reward payload and no renewal option', async () => {
    const memberReferrals = await import('@/actions/member-referrals');
    vi.mocked(memberReferrals.getMemberReferralProgramSettings).mockResolvedValueOnce({
      success: true,
      data: {
        tenantId: 'tenant_ks',
        enabled: true,
        rewardType: 'percent',
        fixedRewardCents: null,
        percentRewardBps: 500,
        settlementMode: 'credit_only',
        payoutThresholdCents: 10000,
        fraudReviewEnabled: false,
        currencyCode: 'EUR',
        qualifyingEventType: 'first_paid_membership',
      },
    });
    vi.mocked(memberReferrals.updateMemberReferralProgramSettings).mockResolvedValue({
      success: true,
      data: {
        tenantId: 'tenant_ks',
        enabled: true,
        rewardType: 'percent',
        fixedRewardCents: 0,
        percentRewardBps: 500,
        settlementMode: 'credit_only',
        payoutThresholdCents: 10000,
        fraudReviewEnabled: false,
        currencyCode: 'EUR',
        qualifyingEventType: 'first_paid_membership',
      },
    });

    render(<AdminCommissionsPage />);

    expect(await screen.findByText('Commission Management')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText('settings.percent_reward')).toHaveValue(500);
      expect(screen.queryByLabelText('settings.fixed_reward')).toBeNull();
      expect(screen.queryByText('Renewal')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save referral settings' }));

    await waitFor(() => {
      expect(memberReferrals.updateMemberReferralProgramSettings).toHaveBeenCalledWith({
        enabled: true,
        rewardType: 'percent',
        fixedRewardCents: null,
        percentRewardBps: 500,
        settlementMode: 'credit_only',
        payoutThresholdCents: 10000,
        fraudReviewEnabled: false,
        currencyCode: 'EUR',
        qualifyingEventType: 'first_paid_membership',
      });
    });
  });

  it('offers a retry and exposes save only after the referral settings load', async () => {
    const { getMemberReferralProgramSettings, updateMemberReferralProgramSettings } =
      await import('@/actions/member-referrals');
    let finishFirstRead!: (
      result: Awaited<ReturnType<typeof getMemberReferralProgramSettings>>
    ) => void;
    const firstRead = new Promise<Awaited<ReturnType<typeof getMemberReferralProgramSettings>>>(
      resolve => {
        finishFirstRead = resolve;
      }
    );
    vi.mocked(getMemberReferralProgramSettings).mockReturnValueOnce(firstRead);

    render(<AdminCommissionsPage />);
    const save = { name: 'Save referral settings' };
    expect(screen.queryByRole('button', save)).not.toBeInTheDocument();
    await act(() => {
      finishFirstRead({ success: false, error: 'Missing tenant context' });
      return firstRead;
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Referral program settings could not be loaded.'
    );
    expect(screen.queryByRole('button', save)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('settings.fixed_reward')).not.toBeInTheDocument();
    expect(updateMemberReferralProgramSettings).not.toHaveBeenCalled();

    const retry = screen.getByRole('button', { name: 'retry' });
    retry.focus();
    await userEvent.setup().keyboard('{Enter}');
    expect(await screen.findByRole('button', save)).toBeEnabled();
    expect(screen.getByRole('heading', { name: 'Member Referral Program Settings' })).toHaveFocus();
    expect(screen.getByLabelText('settings.fixed_reward')).toHaveValue(750);
    expect(updateMemberReferralProgramSettings).not.toHaveBeenCalled();
  });

  it('keeps the loaded settings form and its draft through a row refresh', async () => {
    const { updateCommissionStatus } = await import('@/actions/commissions.admin');
    const { getMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    const readSettings = vi.mocked(getMemberReferralProgramSettings);
    const settings = await readSettings.getMockImplementation()!();
    let finishRefresh!: (
      result: Awaited<ReturnType<typeof getMemberReferralProgramSettings>>
    ) => void;
    const refresh = new Promise<Awaited<ReturnType<typeof getMemberReferralProgramSettings>>>(
      resolve => {
        finishRefresh = resolve;
      }
    );
    readSettings.mockResolvedValueOnce(settings).mockReturnValueOnce(refresh);
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

    render(<AdminCommissionsPage />);
    const amount = await screen.findByLabelText('settings.fixed_reward');
    const save = screen.getByRole('button', { name: 'Save referral settings' });
    expect(amount).toHaveValue(750);
    fireEvent.change(amount, { target: { value: '820' } });
    const row = screen.getByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    await waitFor(() => expect(readSettings).toHaveBeenCalledTimes(2));
    expect(amount).toBeVisible();
    expect(amount).toHaveValue(820);
    expect(save).toBeDisabled();

    await act(() => {
      finishRefresh(settings);
      return refresh;
    });
    expect(screen.getByLabelText('settings.fixed_reward')).toBe(amount);
    expect(amount).toHaveValue(820);
    expect(save).toBeEnabled();
  });

  it('saves another administrator’s newer value together with this form’s own change', async () => {
    const { updateCommissionStatus } = await import('@/actions/commissions.admin');
    const { getMemberReferralProgramSettings, updateMemberReferralProgramSettings } =
      await import('@/actions/member-referrals');
    const readSettings = vi.mocked(getMemberReferralProgramSettings);
    const settings = await readSettings.getMockImplementation()!();
    if (!settings.success || !settings.data) throw new Error('settings fixture');
    readSettings.mockResolvedValueOnce(settings).mockResolvedValueOnce({
      ...settings,
      data: { ...settings.data, fixedRewardCents: 900 },
    });
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

    render(<AdminCommissionsPage />);
    expect(await screen.findByLabelText('settings.fixed_reward')).toHaveValue(750);
    fireEvent.change(screen.getByLabelText('settings.payout_threshold'), {
      target: { value: '4321' },
    });
    const row = screen.getByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    await waitFor(() => expect(screen.getByLabelText('settings.fixed_reward')).toHaveValue(900));
    expect(screen.getByLabelText('settings.payout_threshold')).toHaveValue(4321);
    const save = screen.getByRole('button', { name: 'Save referral settings' });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() =>
      expect(updateMemberReferralProgramSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ fixedRewardCents: 900, payoutThresholdCents: 4321 })
      )
    );
  });

  it('says so when another administrator changed the kind of reward under an edited amount', async () => {
    const { updateCommissionStatus } = await import('@/actions/commissions.admin');
    const { getMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    const readSettings = vi.mocked(getMemberReferralProgramSettings);
    const settings = await readSettings.getMockImplementation()!();
    if (!settings.success || !settings.data) throw new Error('settings fixture');
    readSettings.mockResolvedValueOnce(settings).mockResolvedValueOnce({
      ...settings,
      data: {
        ...settings.data,
        rewardType: 'percent',
        fixedRewardCents: null,
        percentRewardBps: 500,
      },
    });
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

    render(<AdminCommissionsPage />);
    fireEvent.change(await screen.findByLabelText('settings.fixed_reward'), {
      target: { value: '900' },
    });
    const row = screen.getByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('settings.overtaken');
    expect(screen.getByLabelText('settings.percent_reward')).toHaveValue(500);
    expect(screen.queryByLabelText('settings.fixed_reward')).not.toBeInTheDocument();
  });

  it.each([
    ['refused', () => Promise.resolve({ success: false as const, error: 'x' }), 'save_failed', 1],
    ['unanswered', () => Promise.reject(new Error('lost')), 'save_unconfirmed', 2],
  ])('names a %s save and keeps the unsaved values', async (_name, answer, notice, reads) => {
    const { getMemberReferralProgramSettings, updateMemberReferralProgramSettings } =
      await import('@/actions/member-referrals');
    const readSettings = vi.mocked(getMemberReferralProgramSettings);
    readSettings.mockClear();
    vi.mocked(updateMemberReferralProgramSettings).mockImplementationOnce(answer);

    render(<AdminCommissionsPage />);
    fireEvent.change(await screen.findByLabelText('settings.fixed_reward'), {
      target: { value: '820' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save referral settings' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(`settings.${notice}`);
    await waitFor(() => expect(readSettings).toHaveBeenCalledTimes(reads));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save referral settings' })).toBeEnabled()
    );
    expect(screen.getByLabelText('settings.fixed_reward')).toHaveValue(820);
  });

  it('takes no input while the settings are being saved', async () => {
    const { updateMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    vi.mocked(updateMemberReferralProgramSettings).mockReturnValueOnce(new Promise(() => {}));
    render(<AdminCommissionsPage />);
    const amount = await screen.findByLabelText('settings.fixed_reward');
    fireEvent.click(screen.getByRole('button', { name: 'Save referral settings' }));
    await waitFor(() => expect(amount).toBeDisabled());
  });

  it('removes the settings form when a row refresh cannot confirm access to settings', async () => {
    const { updateCommissionStatus } = await import('@/actions/commissions.admin');
    const { getMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    const readSettings = vi.mocked(getMemberReferralProgramSettings);
    readSettings
      .mockImplementationOnce(readSettings.getMockImplementation()!)
      .mockRejectedValueOnce(new Error('Access denied'));
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });

    render(<AdminCommissionsPage />);
    const amount = await screen.findByLabelText('settings.fixed_reward');
    fireEvent.change(amount, { target: { value: '820' } });
    const row = screen.getByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Referral program settings could not be loaded.'
    );
    expect(amount).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Save referral settings' })
    ).not.toBeInTheDocument();
  });
});
