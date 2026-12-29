import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/actions/agent-users', () => ({
  getAgentUsers: vi.fn(() => Promise.resolve([])),
}));

vi.mock('@/components/agent/agent-users-filters', () => ({
  AgentUsersFilters: () => null,
}));
vi.mock('@/i18n/routing', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
}));

const sections = vi.hoisted(() => vi.fn((_props: { canOpenProfiles: boolean }) => null));
const session = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ user: { role: 'agent' } }) as unknown)
);
const renewalRead = vi.hoisted(() => vi.fn());
const authorize = vi.hoisted(() => vi.fn());
vi.mock('@/actions/agent-users/get', () => ({ getAgentRenewals: renewalRead }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: authorize }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
}));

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
  it('heads the list as Clients', async () => {
    render(
      await AgentClientsPage({
        params: Promise.resolve({ locale: 'sq' }),
        searchParams: Promise.resolve({}),
      })
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('clients');
  });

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

      expect(sections).toHaveBeenLastCalledWith({
        users: [],
        canOpenProfiles: expected,
        search: undefined,
      });
    }
  );
});

describe('/agent/clients?filter=renewals', () => {
  const authority = {};
  const user = { id: 'agent-1', role: 'agent', branchId: 'branch-1' };
  const authorized = { session: { user }, authority };
  const open = () =>
    AgentClientsPage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({
        filter: 'renewals',
        search: 'Example',
        branchId: 'injected',
      }),
    });

  it.each([
    null,
    { ...authorized, session: { user: { ...user, role: 'member' } } },
    { ...authorized, session: { user: { ...user, branchId: ' ' } } },
  ])('denies the filtered read for an inadmissible session', async actor => {
    renewalRead.mockClear();
    authorize.mockResolvedValueOnce(actor);
    await expect(open()).rejects.toThrow('notFound');
    expect(renewalRead).not.toHaveBeenCalled();
  });

  it('retains the renewal filter and search at the selected profile', async () => {
    authorize.mockResolvedValueOnce(authorized);
    renewalRead.mockResolvedValueOnce([
      { id: 'client-1', name: 'Example', email: 'test@example.test' },
    ]);
    render(await open());
    expect(screen.getByTestId('agent-renewal-list').querySelector('a')).toHaveAttribute(
      'href',
      '/agent/clients/client-1?search=Example&filter=renewals'
    );
  });

  it('reads through session authority and reports a read failure instead of an empty list', async () => {
    authorize.mockResolvedValueOnce(authorized);
    renewalRead.mockRejectedValueOnce(new Error('read failed'));
    render(await open());
    expect(renewalRead).toHaveBeenLastCalledWith({ ...authorized, search: 'Example' });
    expect(screen.getByRole('alert')).toHaveTextContent('readFailed');
    expect(screen.queryByText('empty')).not.toBeInTheDocument();
  });
});
