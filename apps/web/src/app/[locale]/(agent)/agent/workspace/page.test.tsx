import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  readAgentContactPageMock: vi.fn<() => Promise<unknown>>(() => Promise.resolve(undefined)),
  getTranslationsMock: vi.fn(() => {
    const translations: Record<string, string> = {
      requests: 'Kërkesat',
      members: 'Anëtarët',
      'contactRequests.title': 'Kërkesat për kontaktim',
      'cards.leads.action_text': 'Hap kontaktet',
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
      {initial.page ? initial.page.requests.map(row => row.name).join(', ') || 'empty' : 'failed'}
    </aside>
  ),
}));

import AgentWorkspacePage from './page';

describe('Agent workspace localization', () => {
  it('renders translated workspace copy instead of hardcoded English', async () => {
    const tree = await AgentWorkspacePage({ params: Promise.resolve({ locale: 'en' }) });

    render(tree);

    expect(screen.getByRole('heading', { level: 1, name: 'Kërkesat' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Anëtarët' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kërkesat për kontaktim' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hap kontaktet' })).toHaveAttribute(
      'href',
      '/agent/workspace/leads'
    );
    expect(screen.getByTestId('agent-switch-lite')).toHaveAttribute('href', '/agent/members');
  });

  it('shows the authorized contact requests in the existing workspace', async () => {
    hoisted.readAgentContactPageMock.mockResolvedValueOnce({
      requests: [{ id: 'opaque', name: 'Synthetic Member', email: 'member@example.test' }],
      nextCursor: null,
    });

    render(await AgentWorkspacePage({ params: Promise.resolve({ locale: 'en' }) }));

    expect(screen.getByTestId('agent-contact-request-panel')).toHaveTextContent('Synthetic Member');
  });

  it.each([
    [{ requests: [], nextCursor: null }, 'empty'],
    [null, 'failed'],
  ])(
    'passes a successful empty or failed request read through separately (%s)',
    async (data, state) => {
      hoisted.readAgentContactPageMock.mockResolvedValueOnce(data);
      render(await AgentWorkspacePage({ params: Promise.resolve({ locale: 'mk' }) }));
      expect(screen.getByTestId('agent-contact-request-panel')).toHaveTextContent(state);
    }
  );

  it('offers only the contacts card and no claim link to agents', async () => {
    const tree = await AgentWorkspacePage({ params: Promise.resolve({ locale: 'en' }) });

    const { container } = render(tree);

    expect(screen.queryByTestId('workspace-card-claims')).not.toBeInTheDocument();
    expect(container.querySelector('a[href*="claims"]')).toBeNull();
    expect(screen.getAllByTestId(/^workspace-card-/).map(card => card.dataset.testid)).toEqual([
      'workspace-card-leads',
    ]);
  });
});
