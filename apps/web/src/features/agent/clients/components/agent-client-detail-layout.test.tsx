import { render, screen } from '@testing-library/react';
import { Button } from '@interdomestik/ui';
import type { ComponentProps, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import mk from '@/messages/mk/agent.json';
import { AgentClientDetailV2Page } from './AgentClientDetailV2Page';

vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));
vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: async () => ({
    session: { user: { id: 'agent', role: 'agent', tenantId: 'mk' } },
    authority: {},
  }),
}));
vi.mock('@/app/[locale]/(agent)/agent/clients/[id]/_core', () => ({
  getAgentClientProfileCore: async () => ({
    kind: 'ok',
    member: {
      id: 'member',
      name: 'Тест Член',
      email: 'long.member.address@example.invalid',
      role: 'member',
      createdAt: '2026-01-01',
    },
    membership: { status: 'active', badgeClass: '' },
    preferences: null,
    activities: [],
  }),
}));
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      namespace === 'agent' && key === 'activity.section_title'
        ? mk.agent.activity.section_title
        : key,
}));
vi.mock('@/components/agent/member-notes-card', () => ({ MemberNotesCard: () => null }));
vi.mock('@/components/crm/activity-feed', () => ({ ActivityFeed: () => null }));
vi.mock('@/components/crm/log-activity-dialog', () => ({
  LogActivityDialog: () => <Button>{mk.agent.activity_dialog.trigger}</Button>,
}));
vi.mock('@/app/[locale]/(agent)/agent/clients/[id]/components/membership-card', () => ({
  MembershipCard: () => null,
}));
vi.mock('@/app/[locale]/(agent)/agent/clients/[id]/components/agent-card', () => ({
  AgentCard: () => null,
}));
vi.mock('@/app/[locale]/(agent)/agent/clients/[id]/components/preferences-card', () => ({
  PreferencesCard: () => null,
}));

type AgentClientDetailProps = Parameters<typeof AgentClientDetailV2Page>[0];

async function renderRouteDetail(page: Promise<ReactElement<AgentClientDetailProps>>) {
  const element = await page;
  expect(element.type).toBe(AgentClientDetailV2Page);
  render(await AgentClientDetailV2Page(element.props));
}

describe('Macedonian client detail reflow', () => {
  it('stacks the activity action on phones and wraps the member email', async () => {
    render(await AgentClientDetailV2Page({ id: 'member', locale: 'mk' }));
    const root = screen.getByTestId('agent-member-detail-ready');
    expect(root).toHaveClass('min-w-0', '[overflow-wrap:anywhere]');
    const title = screen.getByRole('heading', { name: mk.agent.activity.section_title });
    expect(title.parentElement).toHaveClass(
      'flex-col',
      'items-start',
      'sm:flex-row',
      'sm:flex-wrap',
      'gap-3'
    );
    expect(title.parentElement).toContainElement(
      screen.getByRole('button', { name: mk.agent.activity_dialog.trigger })
    );
    expect(screen.getByText('long.member.address@example.invalid')).toHaveClass(
      'min-w-0',
      '[overflow-wrap:anywhere]'
    );
    for (const grid of root.querySelectorAll(':scope > .grid'))
      expect(grid).toHaveClass('min-w-0', 'grid-cols-1');
  });

  it('returns to the clients list by default', async () => {
    render(await AgentClientDetailV2Page({ id: 'member', locale: 'mk' }));
    expect(screen.getByTestId('agent-member-detail-back')).toHaveAttribute(
      'href',
      '/agent/clients'
    );
  });

  it('returns to My Members when opened from the members route', async () => {
    const { default: AgentMemberDetailPage } =
      await import('@/app/[locale]/(agent)/agent/members/[memberId]/page');
    await renderRouteDetail(
      AgentMemberDetailPage({ params: Promise.resolve({ locale: 'mk', memberId: 'member' }) })
    );
    const back = screen.getByTestId('agent-member-detail-back');
    expect(back).toHaveAttribute('href', '/agent/members');
    expect(back).toHaveAccessibleName('actions.back');
  });

  it('keeps the clients route returning to the clients list', async () => {
    const { default: AgentMemberProfilePage } =
      await import('@/app/[locale]/(agent)/agent/clients/[id]/page');
    await renderRouteDetail(
      AgentMemberProfilePage({ params: Promise.resolve({ locale: 'mk', id: 'member' }) })
    );
    expect(screen.getByTestId('agent-member-detail-back')).toHaveAttribute(
      'href',
      '/agent/clients'
    );
  });

  it('renders no claim section for an attributed client', async () => {
    render(await AgentClientDetailV2Page({ id: 'member', locale: 'mk' }));
    const root = screen.getByTestId('agent-member-detail-ready');
    expect(root.textContent).not.toMatch(/claims_overview|recent_claims|claims\./);
    expect(root.querySelector('a[href*="claims"]')).toBeNull();
  });
});
