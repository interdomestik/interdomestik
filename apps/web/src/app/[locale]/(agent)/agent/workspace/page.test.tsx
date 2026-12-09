import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  readAgentContactPageMock: vi.fn<() => Promise<unknown>>(() => Promise.resolve(undefined)),
  getTranslationsMock: vi.fn(() => {
    const translations: Record<string, string> = {
      title: 'Hapësira Pro e Agjentit',
      subtitle: 'Mjete të avancuara dhe kontrolle për përdoruesit e avancuar.',
      switch_to_lite: 'Kalo në Lite',
      'cards.leads.title': 'Lead-et (Pro)',
      'cards.leads.headline': 'Menaxho të gjitha',
      'cards.leads.description': 'Filtrim i avancuar, veprime në grup dhe eksporte.',
      'cards.leads.action_text': 'Hap Lead-et',
      'cards.reports.title': 'Raportet',
      'cards.reports.headline': 'Analitikë',
      'cards.reports.description': 'Metrika të performancës dhe raporte komisionesh.',
      'cards.reports.action_text': 'Së shpejti',
    };

    return Promise.resolve((key: string) => translations[key] || key);
  }),
}));

vi.mock('next-intl/server', () => ({
  getTranslations: hoisted.getTranslationsMock,
}));

vi.mock('@/i18n/routing', () => ({
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@/features/office-agent-contact/read.server', () => ({
  readAgentContactPage: hoisted.readAgentContactPageMock,
}));

vi.mock('@/features/office-agent-contact/agent-contact-panel', () => ({
  AgentContactPanel: ({
    initial,
  }: {
    initial: { page: null | { requests: { name: string }[] } };
  }) => (
    <aside data-testid="agent-contact-request-panel">
      {initial.page?.requests.map(row => row.name).join(', ')}
    </aside>
  ),
}));

import AgentWorkspacePage from './page';

describe('Agent workspace localization', () => {
  it('renders translated workspace copy instead of hardcoded English', async () => {
    const tree = await AgentWorkspacePage({ params: Promise.resolve({ locale: 'en' }) });

    render(tree);

    expect(screen.getByText('Hapësira Pro e Agjentit')).toBeInTheDocument();
    expect(screen.getByText('Kalo në Lite')).toBeInTheDocument();
    expect(screen.getByText('Lead-et (Pro)')).toBeInTheDocument();
    expect(screen.getByText('Hap Lead-et')).toBeInTheDocument();
    expect(screen.getByTestId('agent-switch-lite')).toHaveAttribute('href', '/agent/members');
    expect(screen.getByRole('button', { name: 'Së shpejti' })).toBeDisabled();
  });

  it('shows the authorized contact requests in the existing workspace', async () => {
    hoisted.readAgentContactPageMock.mockResolvedValueOnce({
      requests: [{ id: 'opaque', name: 'Synthetic Member', email: 'member@example.test' }],
      nextCursor: null,
    });

    render(await AgentWorkspacePage({ params: Promise.resolve({ locale: 'en' }) }));

    expect(screen.getByTestId('agent-contact-request-panel')).toHaveTextContent('Synthetic Member');
  });

  it('offers no claim card or claim link to agents', async () => {
    const tree = await AgentWorkspacePage({ params: Promise.resolve({ locale: 'en' }) });

    const { container } = render(tree);

    expect(screen.queryByTestId('workspace-card-claims')).not.toBeInTheDocument();
    expect(container.querySelector('a[href*="claims"]')).toBeNull();
    expect(screen.getAllByTestId(/^workspace-card-/).map(card => card.dataset.testid)).toEqual([
      'workspace-card-leads',
      'workspace-card-reports',
    ]);
  });
});
