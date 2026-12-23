import './_core.entry.test-support';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AdminCommissionsPage from './_core.entry';

describe('Admin commission referral settings form', () => {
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
    vi.mocked(updateMemberReferralProgramSettings).mockResolvedValueOnce(settings);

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
    let finish!: (answer: { success: false; error: string }) => void;
    vi.mocked(updateMemberReferralProgramSettings).mockReturnValueOnce(
      new Promise(resolve => (finish = resolve))
    );
    render(<AdminCommissionsPage />);
    const amount = await screen.findByLabelText('settings.fixed_reward');
    fireEvent.click(screen.getByRole('button', { name: 'Save referral settings' }));
    await waitFor(() => expect(amount).toBeDisabled());
    finish({ success: false, error: 'x' });
    await waitFor(() => expect(amount).toBeEnabled());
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
