import { render, screen, within } from '@testing-library/react';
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
vi.mock('@/i18n/routing', () => ({
  Link: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a {...props} />
  ),
}));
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
      data: [
        {
          currency: 'EUR',
          totalPending: 1,
          totalApproved: 0,
          totalPaid: 0,
          pendingCount: 1,
          approvedCount: 0,
          paidCount: 0,
        },
      ],
    });

    render(await AgentCommissionsPage({ params: Promise.resolve({ locale: 'en' }) }));

    expect(screen.getByRole('alert')).toHaveTextContent('readFailed');
    expect(screen.getByRole('region', { name: 'summary' })).toBeInTheDocument();
    expect(screen.queryByText('noCommissions')).not.toBeInTheDocument();
  });

  it('shows currency-specific earnings and sorts payment history by the actual payment date', async () => {
    const paid = { status: 'paid', type: 'renewal', earnedAt: new Date('2026-03-02') };
    reads.list.mockResolvedValueOnce({
      success: true,
      data: [
        { ...paid, id: 'undated', memberName: 'Undated', amount: '95.00', currency: 'EUR' },
        {
          ...paid,
          id: 'older',
          memberName: 'Older',
          paidAt: new Date('2026-02-08'),
          amount: '45.00',
          currency: 'EUR',
        },
        {
          ...paid,
          id: 'latest',
          memberName: 'Latest',
          paidAt: new Date('2026-02-09'),
          amount: '220.00',
          currency: 'MKD',
        },
        { ...paid, id: 'void', status: 'void', amount: '900.00', currency: 'MKD' },
      ],
    });
    reads.summary.mockResolvedValueOnce({
      success: true,
      data: [
        { currency: 'EUR', totalPaid: 140, totalApproved: 40, totalPending: 11 },
        { currency: 'MKD', totalPaid: 220, totalApproved: 0, totalPending: 3 },
      ],
    });

    render(await AgentCommissionsPage({ params: Promise.resolve({ locale: 'en' }) }));

    const summary = screen.getByRole('region', { name: 'summary' });
    expect(within(summary).getByText('€180.00')).toBeVisible();
    expect(within(summary).getAllByText('MKD 220.00')).toHaveLength(2);
    expect(summary).not.toHaveTextContent('900');
    expect(screen.getByText('status.void')).toBeVisible();
    expect(screen.getByText('900.00', { exact: false })).toHaveTextContent('MKD');
    expect(screen.getByText('Latest').closest('li')).toHaveTextContent('MKD 220.00');
    expect(screen.getByText('Older').closest('li')).toHaveTextContent('02/08/2026');
    expect(screen.getByText('Undated').closest('li')).toHaveTextContent('undated');
    expect(screen.getAllByRole('listitem').map(row => row.textContent)).toEqual([
      expect.stringContaining('Latest'),
      expect.stringContaining('Older'),
      expect.stringContaining('Undated'),
      expect.stringContaining('status.void'),
    ]);
  });

  it('does not invoke referral issuance from the read-only home link', async () => {
    reads.referral.mockClear();
    reads.summary.mockResolvedValueOnce({ success: true, data: [] });
    reads.list.mockResolvedValueOnce({ success: true, data: [] });
    render(
      await AgentCommissionsPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({ view: 'amounts' }),
      })
    );
    expect(reads.referral).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'referralLink.title' })).toHaveAttribute(
      'href',
      '/agent/commissions'
    );
    expect(screen.getByText('noCommissions')).toBeVisible();
  });
});
