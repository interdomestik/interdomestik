import './_core.entry.test-support';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, StrictMode } from 'react';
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

  type Stored = { fixedRewardCents: number; version: string };
  type Answer = 'success' | 'conflict' | 'refused' | 'none';

  // The form owns one request: every possible answer, what it then shows, and the version it saves
  // over next. `reread` is what the one fresh read after a missing answer finds.
  it.each<{
    answer: Answer;
    reread?: Stored | 'failed';
    shows: number;
    notice?: string;
    next: string;
  }>([
    // The server's answer is shown, not what was typed.
    { answer: 'success', shows: 825, next: 'v2' },
    { answer: 'conflict', shows: 900, notice: 'overtaken', next: 'v2' },
    { answer: 'refused', shows: 820, notice: 'save_failed', next: 'v1' },
    { answer: 'none', reread: { fixedRewardCents: 820, version: 'v2' }, shows: 820, next: 'v2' },
    {
      answer: 'none',
      reread: { fixedRewardCents: 750, version: 'v1' },
      shows: 820,
      notice: 'save_failed',
      next: 'v1',
    },
    {
      answer: 'none',
      reread: { fixedRewardCents: 900, version: 'v2' },
      shows: 900,
      notice: 'overtaken',
      next: 'v2',
    },
    { answer: 'none', reread: 'failed', shows: 820, notice: 'save_unconfirmed', next: 'v1' },
  ])('after $answer (reread: $reread) shows $shows and saves over $next', async state => {
    const { getMemberReferralProgramSettings, updateMemberReferralProgramSettings } =
      await import('@/actions/member-referrals');
    const read = vi.mocked(getMemberReferralProgramSettings);
    const update = vi.mocked(updateMemberReferralProgramSettings);
    const first = await read();
    if (!first.success) throw new Error('settings fixture');
    read.mockClear();
    const { data } = first;
    const answers: Record<Answer, () => ReturnType<typeof updateMemberReferralProgramSettings>> = {
      success: () =>
        Promise.resolve({
          success: true,
          changed: true,
          data: { ...data, fixedRewardCents: 825, version: 'v2' },
        }),
      conflict: () =>
        Promise.resolve({
          success: false,
          code: 'CONFLICT',
          error: 'x',
          data: { ...data, fixedRewardCents: 900, version: 'v2' },
        }),
      refused: () => Promise.resolve({ success: false, error: 'x' }),
      none: () => Promise.reject(new Error('lost')),
    };
    update.mockReset().mockImplementation(answers[state.answer]);

    render(<AdminCommissionsPage />);
    const amount = await screen.findByLabelText('settings.fixed_reward');
    fireEvent.change(amount, { target: { value: '820' } });
    if (state.reread === 'failed') read.mockRejectedValueOnce(new Error('lost'));
    else if (state.reread) {
      read.mockResolvedValueOnce({ success: true, data: { ...data, ...state.reread } });
    }
    const save = screen.getByRole('button', { name: 'Save referral settings' });
    fireEvent.click(save);
    // Locked while saving: what the answer meets is what was sent.
    await waitFor(() => expect(amount).toBeDisabled());
    await waitFor(() => expect(save).toBeEnabled());

    expect(amount).toHaveValue(state.shows);
    if (state.notice) {
      expect(screen.getByRole('alert')).toHaveTextContent(`settings.${state.notice}`);
    } else {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    }
    expect(read).toHaveBeenCalledTimes(state.reread ? 2 : 1);
    fireEvent.click(save);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ observedVersion: state.next, fixedRewardCents: state.shows })
    );
    await waitFor(() => expect(save).toBeEnabled());
  });

  it('sends one save for two clicks in one moment', async () => {
    const { updateMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    const update = vi.mocked(updateMemberReferralProgramSettings);
    update.mockReset().mockResolvedValue({ success: false, error: 'x' });
    render(<AdminCommissionsPage />);
    const save = await screen.findByRole('button', { name: 'Save referral settings' });
    act(() => {
      save.click();
      save.click();
    });
    await waitFor(() => expect(save).toBeEnabled());
    expect(update).toHaveBeenCalledOnce();
  });

  it('is not read again or touched when a row below changes', async () => {
    const { getAllCommissions, updateCommissionStatus } =
      await import('@/actions/commissions.admin');
    const { getMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    vi.mocked(updateCommissionStatus).mockResolvedValueOnce({ success: true });
    const commissions = vi.mocked(getAllCommissions);
    const answer = await commissions.getMockImplementation()!();
    commissions.mockClear();
    let finishReload!: (value: typeof answer) => void;
    commissions
      .mockResolvedValueOnce(answer)
      .mockReturnValueOnce(new Promise(resolve => (finishReload = resolve)));
    render(<AdminCommissionsPage />);
    const amount = await screen.findByLabelText('settings.fixed_reward');
    fireEvent.change(amount, { target: { value: '820' } });
    const row = await screen.findByTestId('commission-row-commission-1');
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'approved' } });

    await waitFor(() => expect(getAllCommissions).toHaveBeenCalledTimes(2));
    expect(amount).toHaveValue(820);
    await act(() => {
      finishReload(answer);
      return Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByText('loading')).not.toBeInTheDocument());
    expect(getMemberReferralProgramSettings).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('settings.fixed_reward')).toBe(amount);
    expect(amount).toHaveValue(820);
    expect(amount).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save referral settings' })).toBeEnabled();
  });

  it('keeps the draft when the page is hidden and shown again', async () => {
    const { getMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <AdminCommissionsPage />
      </Activity>
    );
    const view = render(page('visible'));
    const amount = await screen.findByLabelText('settings.fixed_reward');
    fireEvent.change(amount, { target: { value: '820' } });
    view.rerender(page('hidden'));
    view.rerender(page('visible'));
    await screen.findByTestId('commission-row-commission-1');
    expect(screen.getByLabelText('settings.fixed_reward')).toHaveValue(820);
    expect(getMemberReferralProgramSettings).toHaveBeenCalledOnce();
  });

  it('ignores an older opening read that ends after the form was filled', async () => {
    const { getMemberReferralProgramSettings } = await import('@/actions/member-referrals');
    const read = vi.mocked(getMemberReferralProgramSettings);
    const answer = await read();
    let finishOlder!: (value: typeof answer) => void;
    read.mockReturnValueOnce(new Promise(resolve => (finishOlder = resolve)));
    render(
      <StrictMode>
        <AdminCommissionsPage />
      </StrictMode>
    );
    const amount = await screen.findByLabelText('settings.fixed_reward');
    fireEvent.change(amount, { target: { value: '820' } });
    await act(() => {
      finishOlder(answer);
      return Promise.resolve();
    });
    expect(screen.getByLabelText('settings.fixed_reward')).toHaveValue(820);
  });

  it('stays on screen while a currency is typed letter by letter', async () => {
    render(<AdminCommissionsPage />);
    const currency = await screen.findByLabelText('settings.currency_code');
    const save = screen.getByRole('button', { name: 'Save referral settings' });
    for (const typed of ['', 'M', 'MK', 'M1!', 'ZZZ']) {
      fireEvent.change(currency, { target: { value: typed } });
      expect(currency).toHaveValue(typed);
      expect(save).toBeDisabled();
    }
    fireEvent.change(currency, { target: { value: 'MKD' } });
    expect(save).toBeEnabled();
  });

  it('shows a reward that was stored with an invalid currency instead of failing', async () => {
    const { listMemberReferralRewards } = await import('@/actions/member-referrals');
    const list = vi.mocked(listMemberReferralRewards);
    const rewards = await list();
    if (!rewards.success || !rewards.data) throw new Error('rewards fixture');
    list.mockResolvedValueOnce({
      ...rewards,
      data: rewards.data.map(reward => ({ ...reward, currencyCode: 'A1!' })),
    });
    render(<AdminCommissionsPage />);
    expect(await screen.findByText(/7\.50 A1!/)).toBeInTheDocument();
  });
});
