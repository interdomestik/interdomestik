import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () =>
    Object.assign((key: string) => `t:${key}`, { has: (key: string) => key === 'vehicle' }),
}));

import { MemberClaimFactsCard } from './member-claim-facts-card';

describe('MemberClaimFactsCard', () => {
  it('hides the amount row when the claim has no amount', () => {
    render(
      <MemberClaimFactsCard
        claim={{
          description: 'Lloji i rastit: X\nProblemi: Y',
          amount: null,
          currency: 'EUR',
          createdAt: '2026-12-21T10:00:00Z',
        }}
      />
    );
    expect(screen.queryByText('t:table.amount')).not.toBeInTheDocument();
    expect(screen.queryByText('EUR')).not.toBeInTheDocument();
    expect(screen.getByText(/Lloji i rastit: X/)).toHaveClass('whitespace-pre-line');
  });

  it('shows a formatted amount when present', () => {
    render(
      <MemberClaimFactsCard
        claim={{
          description: 'Përshkrim',
          amount: '1200',
          currency: 'EUR',
          companyName: 'Fixture insurer',
          category: 'vehicle',
          createdAt: '2026-12-21T10:00:00Z',
        }}
      />
    );
    expect(screen.getByText('t:table.amount')).toBeInTheDocument();
    expect(screen.getByText('Fixture insurer')).toBeVisible();
    expect(screen.getByText('t:vehicle')).toBeVisible();
    expect(screen.getByText('21.12.2026')).toBeVisible();
    expect(screen.getByText(/1\.200,00/)).toBeInTheDocument();
  });
});
