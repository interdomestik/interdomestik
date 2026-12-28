import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

const reads = vi.hoisted(() => ({
  list: vi.fn(),
  summary: vi.fn(),
  referral: vi.fn(() => Promise.resolve({ success: false })),
  session: {},
  authority: {},
}));

vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));
vi.mock('@/actions/commissions/context', () => ({
  getActionContext: () => Promise.resolve({ session: reads.session, authority: reads.authority }),
}));
vi.mock('@interdomestik/domain-membership-billing/commissions/get-my', () => ({
  getMyCommissionsCore: reads.list,
}));
vi.mock('@interdomestik/domain-membership-billing/commissions/summary', () => ({
  getMyCommissionSummaryCore: reads.summary,
}));
vi.mock('@interdomestik/domain-referrals/referrals/get-agent-link', () => ({
  getAgentReferralLinkCore: reads.referral,
}));
vi.mock('@/components/agent/referral-link-card', () => ({ ReferralLinkCard: () => null }));

import AgentCommissionsPage from './_core.entry';

describe('Agent commissions read states', () => {
  it('shows a summary-specific failure when the commissions list loaded', async () => {
    reads.list.mockResolvedValueOnce({ success: true, data: [] });
    reads.summary.mockResolvedValueOnce({ success: false });

    render(await AgentCommissionsPage({ params: Promise.resolve({ locale: 'en' }) }));

    expect(reads.referral).toHaveBeenCalledWith({
      session: reads.session,
      authority: reads.authority,
    });
    expect(reads.summary).toHaveBeenCalledWith({
      session: reads.session,
      authority: reads.authority,
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/^summaryReadFailed$/);
    expect(screen.getByText('noCommissions')).toBeInTheDocument();
  });

  it('shows a failed list read separately from a successful summary', async () => {
    reads.list.mockResolvedValueOnce({ success: false });
    reads.summary.mockResolvedValueOnce({
      success: true,
      data: {
        totalPending: 1,
        totalApproved: 0,
        totalPaid: 0,
        pendingCount: 1,
        approvedCount: 0,
        paidCount: 0,
      },
    });

    render(await AgentCommissionsPage({ params: Promise.resolve({ locale: 'en' }) }));

    expect(screen.getByRole('alert')).toHaveTextContent('readFailed');
    expect(screen.getByText('summary')).toBeInTheDocument();
    expect(screen.queryByText('noCommissions')).not.toBeInTheDocument();
  });
});
