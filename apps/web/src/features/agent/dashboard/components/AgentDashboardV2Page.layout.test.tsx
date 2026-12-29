import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { hoisted, sessionAuthority } from './__tests__/agent-dashboard.test-support';
import styles from './agent-home.module.css';
import { AgentDashboardV2Page } from './AgentDashboardV2Page';

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: async () => ({
    session: await hoisted.getSessionMock(),
    authority: sessionAuthority,
  }),
}));

describe('AgentDashboardV2Page More layout', () => {
  it('uses shrinkable tools and details grids inside the More container', async () => {
    render(await AgentDashboardV2Page({ locale: 'mk', tier: 'pro' }));
    const tools = screen.getByTestId('agent-home-more').querySelector(`.${styles.tools}`);
    const details = tools?.querySelector(`.${styles.toolDetails}`);
    expect(details?.children[0]).toHaveClass('min-w-0');
    expect(details?.children[1]).toHaveClass('min-w-0');
    expect(details?.children[2]).toHaveClass('min-w-0', 'col-span-full');
  });

  it('keeps the CRM arrow beside its label in More', async () => {
    const { container } = render(await AgentDashboardV2Page({ locale: 'sq', tier: 'pro' }));
    expect(container.querySelector('a[href="/agent/crm"]')).toHaveClass(styles.crmRow);
  });

  it('omits campaign and guides and keeps leaderboard, branch and verified card in a closed disclosure', async () => {
    const { container } = render(await AgentDashboardV2Page({ locale: 'mk', tier: 'pro' }));
    const more = screen.getByTestId('agent-home-more');
    expect(more).not.toHaveAttribute('open');
    expect(container.querySelector('a[href="/agent/toolkit/campaign"]')).not.toBeInTheDocument();
    expect(container.querySelector('a[href="/agent/toolkit/guides"]')).not.toBeInTheDocument();
    for (const id of ['agent-leaderboard', 'agent-branch', 'agent-verification']) {
      expect(container.querySelector(`#${id}`)?.parentElement?.closest('details')).toBe(more);
    }
  });
});
