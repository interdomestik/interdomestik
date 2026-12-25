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
        version: 'v1',
      },
    });
    vi.mocked(memberReferrals.updateMemberReferralProgramSettings).mockResolvedValue({
      success: true,
      changed: true,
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
        version: 'v1',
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
        observedVersion: 'v1',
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

  it.each([
    ['a refusal', () => Promise.resolve({ success: false as const, error: 'x' }), 'action_failed'],
    ['no answer', () => Promise.reject(new Error('lost')), 'action_unconfirmed'],
  ])('reads the rewards again after %s and names it', async (_name, answer, message) => {
    const { listMemberReferralRewards, updateMemberReferralRewardStatus } =
      await import('@/actions/member-referrals');
    vi.mocked(updateMemberReferralRewardStatus).mockImplementationOnce(answer as never);
    const rewards = vi.mocked(listMemberReferralRewards);
    const first = await rewards();
    if (!first.success || !first.data) throw new Error('rewards fixture');
    rewards.mockClear();
    rewards.mockResolvedValueOnce(first).mockResolvedValueOnce({
      ...first,
      data: first.data.map(item => ({ ...item, status: 'void' as const })),
    });
    render(<AdminCommissionsPage />);
    const reward = await screen.findByText(/^Reward /);
    const row = reward.closest<HTMLElement>('div.rounded-lg')!;
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    expect(await screen.findByRole('alert')).toHaveTextContent(`rewards.${message}`);
    await waitFor(() => expect(within(row).getByRole('textbox')).toHaveValue('void'));
    expect(rewards).toHaveBeenCalledTimes(2);
  });

  it('keeps the reward rows during a reload and clears them when access was refused', async () => {
    const { listMemberReferralRewards, updateMemberReferralRewardStatus } =
      await import('@/actions/member-referrals');
    const rewards = vi.mocked(listMemberReferralRewards);
    const first = await rewards();
    let finish!: (value: Awaited<ReturnType<typeof listMemberReferralRewards>>) => void;
    rewards
      .mockResolvedValueOnce(first)
      .mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    vi.mocked(updateMemberReferralRewardStatus).mockResolvedValueOnce({
      success: false,
      error: 'x',
    });
    render(<AdminCommissionsPage />);
    const reward = await screen.findByText(/^Reward /);
    const status = within(reward.closest<HTMLElement>('div.rounded-lg')!).getByRole('textbox');
    fireEvent.change(status, { target: { value: 'approved' } });
    expect(await screen.findByText('loading')).toBeInTheDocument();
    expect(reward).toBeVisible();
    expect(status).toBeDisabled();
    await act(() => {
      finish({ success: false, error: 'Unauthorized' });
      return Promise.resolve();
    });
    await waitFor(() => expect(reward).not.toBeInTheDocument());
    expect(screen.getByText('The list could not be loaded.')).toBeInTheDocument();
  });
});
