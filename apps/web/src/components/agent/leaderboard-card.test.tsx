import { getAgentLeaderboard } from '@/actions/leaderboard';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

type Answer = Awaited<ReturnType<typeof getAgentLeaderboard>>;
const read = vi.mocked(getAgentLeaderboard);
const ranked = (name: string): Answer => ({
  success: true,
  data: {
    period: 'month',
    currentUserRank: 12,
    topAgents: [
      {
        rank: 1,
        agentId: name,
        agentName: name,
        agentImage: null,
        dealCount: 1,
        totalEarned: 5,
        isCurrentUser: false,
      },
    ],
  },
});

describe('LeaderboardCard', () => {
  beforeEach(() => read.mockReset());

  it.each<readonly [string, () => Promise<Answer>]>([
    ['refusal', () => Promise.resolve({ success: false, error: 'refused' } as Answer)],
    ['lost answer', () => Promise.reject(new Error('lost'))],
  ])('says a failed first read after a %s and reads again on request', async (_name, answer) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    read.mockImplementationOnce(answer).mockResolvedValueOnce(ranked('Arta'));
    render(<LeaderboardCard />);

    expect(await screen.findByRole('alert')).toHaveTextContent('readFailed');
    expect(screen.queryByText('noData')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    expect(await screen.findByText('Arta')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows neither old rows nor the old rank when another period cannot be read', async () => {
    read.mockResolvedValueOnce(ranked('Arta'));
    read.mockResolvedValueOnce({ success: false, error: 'refused' } as Answer);
    render(<LeaderboardCard />);
    expect(await screen.findByText('#12')).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'week' }), { button: 0 });

    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('Arta')).not.toBeInTheDocument();
    expect(screen.queryByText('#12')).not.toBeInTheDocument();
  });

  it('drops a late answer of the period that is no longer shown', async () => {
    let answerMonth!: (value: Answer) => void;
    read.mockReturnValueOnce(new Promise(resolve => (answerMonth = resolve)));
    read.mockResolvedValueOnce(ranked('Week'));
    render(<LeaderboardCard />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'week' }), { button: 0 });
    expect(await screen.findByText('Week')).toBeVisible();
    await act(() => {
      answerMonth(ranked('Month'));
      return Promise.resolve();
    });
    expect(screen.getByText('Week')).toBeVisible();
    expect(screen.queryByText('Month')).not.toBeInTheDocument();
  });

  it('still says that there is no ranking after an empty answer', async () => {
    read.mockResolvedValueOnce({
      success: true,
      data: { period: 'month', topAgents: [], currentUserRank: null },
    });
    render(<LeaderboardCard />);
    expect(await screen.findByText('noData')).toBeVisible();
  });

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
