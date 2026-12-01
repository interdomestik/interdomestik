import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LeaderboardCard } from './leaderboard-card';

vi.mock('@/actions/leaderboard', () => ({ getAgentLeaderboard: vi.fn() }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

function renderLeaderboard() {
  return render(
    <LeaderboardCard
      initialResult={{
        success: true,
        data: { period: 'month', topAgents: [], currentUserRank: null },
      }}
    />
  );
}

describe('LeaderboardCard', () => {
  it('keeps a labelled panel for each period and shows only the selected panel', () => {
    renderLeaderboard();

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    for (const tab of tabs) {
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
      expect(panel).toHaveAttribute('role', 'tabpanel');
      expect(panel).toHaveAttribute('aria-labelledby', tab.id);
      if (tab.getAttribute('aria-selected') === 'true') {
        expect(panel).toBeVisible();
      } else {
        expect(panel).not.toBeVisible();
      }
    }
  });

  it('uses opaque theme colors for inactive tabs', () => {
    renderLeaderboard();

    expect(screen.getByRole('tablist')).toHaveClass(
      'bg-muted-100',
      'text-foreground',
      'dark:bg-muted-700'
    );
  });
});
