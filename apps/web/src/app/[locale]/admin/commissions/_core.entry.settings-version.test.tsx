import './_core.entry.test-support';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AdminCommissionsPage from './_core.entry';

describe('Admin commission settings version and currency', () => {
  it('shows the saved values after a conflict and saves over their version next', async () => {
    const memberReferrals = await import('@/actions/member-referrals');
    const read = await vi.mocked(memberReferrals.getMemberReferralProgramSettings)();
    if (!read.success) throw new Error('settings fixture');
    const update = vi.mocked(memberReferrals.updateMemberReferralProgramSettings);
    update.mockReset();
    update.mockResolvedValue({
      success: false,
      code: 'CONFLICT',
      error: 'changed',
      data: { ...read.data, fixedRewardCents: 900, version: 'v2' },
    });
    render(<AdminCommissionsPage />);
    const amount = await screen.findByLabelText('settings.fixed_reward');
    await waitFor(() => expect(amount).toHaveValue(750));
    fireEvent.change(amount, { target: { value: '820' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save referral settings' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('settings.overtaken');
    expect(amount).toHaveValue(900);
    const save = screen.getByRole('button', { name: 'Save referral settings' });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() =>
      expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ observedVersion: 'v2' }))
    );
  });

  it('cannot save the placeholder values when the settings could not be read', async () => {
    const memberReferrals = await import('@/actions/member-referrals');
    const update = vi.mocked(memberReferrals.updateMemberReferralProgramSettings);
    update.mockClear();
    const read = vi.mocked(memberReferrals.getMemberReferralProgramSettings);
    read.mockResolvedValueOnce({ success: false, error: 'Failed to read' });
    render(<AdminCommissionsPage />);
    expect(await screen.findByText(/Reward reward-1/i)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save referral settings' });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(update).not.toHaveBeenCalled();
  });

  it('stays on screen while a currency is typed letter by letter', async () => {
    render(<AdminCommissionsPage />);
    const currency = await screen.findByLabelText('settings.currency_code');
    const save = screen.getByRole('button', { name: 'Save referral settings' });
    await waitFor(() => expect(save).toBeEnabled());
    for (const typed of ['', 'M', 'MK', 'M1!']) {
      fireEvent.change(currency, { target: { value: typed } });
      expect(currency).toHaveValue(typed);
      expect(save).toBeDisabled();
    }
    fireEvent.change(currency, { target: { value: 'MKD' } });
    expect(save).toBeEnabled();
  });

  it('shows a reward that was stored with an invalid currency instead of failing', async () => {
    const memberReferrals = await import('@/actions/member-referrals');
    const list = vi.mocked(memberReferrals.listMemberReferralRewards);
    const rewards = await list();
    if (!rewards.success || !rewards.data) throw new Error('rewards fixture');
    list.mockResolvedValueOnce({
      ...rewards,
      data: rewards.data.map(reward => ({ ...reward, currencyCode: 'A1!' })),
    });
    render(<AdminCommissionsPage />);
    expect(await screen.findByText('Commission Management')).toBeInTheDocument();
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(await screen.findByText(/Reward reward-1\S* • 7\.50 A1!/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save referral settings' })).toBeInTheDocument();
  });
});
