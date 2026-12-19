import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/actions/agent-users', () => ({
  getAgentUsers: vi.fn(() => Promise.resolve([])),
}));

vi.mock('@/components/agent/agent-users-filters', () => ({
  AgentUsersFilters: () => null,
}));

const sections = vi.hoisted(() => vi.fn((_props: { canOpenProfiles: boolean }) => null));
const session = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ user: { role: 'agent' } }) as unknown)
);

vi.mock('@/components/agent/agent-users-sections', () => ({
  AgentUsersSections: (props: { canOpenProfiles: boolean }) => sections(props),
}));

vi.mock('@/lib/auth.server', () => ({ getCachedSession: session }));

vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: () => Promise.resolve((key: string) => key),
}));

import AgentClientsPage from './_core.entry';

describe('/agent/clients list header', () => {
  it('does not render enrollment CTA during pilot', async () => {
    const element = await AgentClientsPage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({}),
    });

    render(element);

    expect(document.querySelector('a[href="/agent/clients/new"]')).toBeNull();
    expect(screen.queryByText(/register member/i)).not.toBeInTheDocument();
  });

  it.each([
    ['agent', true],
    ['admin', false],
  ])(
    'passes canOpenProfiles for a %s-primary session as the detail page admits it',
    async (role, expected) => {
      session.mockResolvedValueOnce({ user: { role } });
      const element = await AgentClientsPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({}),
      });

      render(element);

      expect(sections).toHaveBeenLastCalledWith({ users: [], canOpenProfiles: expected });
    }
  );
});
