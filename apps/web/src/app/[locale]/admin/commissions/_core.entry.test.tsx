import { intl } from './_core.entry.test-support';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AdminCommissionsPage from './_core.entry';

describe('Admin commissions page', () => {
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
    });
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
});
