import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  headers: vi.fn(),
  read: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  notFound: vi.fn(() => {
    throw new Error('not-found');
  }),
}));

vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect, notFound: mocks.notFound }));
vi.mock('next-intl/server', () => ({
  getTranslations: ({ namespace }: { namespace: string }) =>
    Promise.resolve((key: string) => `${namespace}.${key}`),
  setRequestLocale: vi.fn(),
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('./_core', () => ({ getAgentMembersPageData: mocks.read }));
vi.mock('./components/agent-members-search', () => ({
  AgentMembersSearch: ({ initialQuery }: { initialQuery: string }) => (
    <input type="search" value={initialQuery} readOnly />
  ),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

import AgentMembersPage, { generateMetadata } from './page';

describe('AgentMembersPage session capability', () => {
  const params = Promise.resolve({ locale: 'de' });
  const requestHeaders = new Headers({ cookie: 'test-session' });
  const authority = mintTestTenantAuthority('tenant_mk', { userId: 'agent-1', role: 'agent' });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.headers.mockResolvedValue(requestHeaders);
    mocks.authorize.mockResolvedValue({
      session: {
        user: { id: 'agent-1', role: 'agent', tenantId: 'tenant_ks', accessTenantId: 'tenant_mk' },
      },
      authority,
    });
    mocks.read.mockResolvedValue({ members: [] });
  });

  it('authenticates request headers and forwards the exact access-tenant authority', async () => {
    await AgentMembersPage({ params, searchParams: Promise.resolve({ q: 'Arta' }) });
    expect(mocks.authorize).toHaveBeenCalledExactlyOnceWith(requestHeaders);
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith({
      authority,
      searchParams: { q: 'Arta' },
    });
  });

  it('redirects unauthenticated requests before reading members', async () => {
    mocks.authorize.mockResolvedValue(null);
    await expect(AgentMembersPage({ params })).rejects.toThrow('redirect:/de/login');
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it.each(['member', 'admin', 'super_admin', null])(
    'denies the %s role before reading members',
    async role => {
      mocks.authorize.mockResolvedValue({ session: { user: { id: 'user-1', role } }, authority });
      await expect(AgentMembersPage({ params })).rejects.toThrow('not-found');
      expect(mocks.read).not.toHaveBeenCalled();
    }
  );

  it('propagates missing tenant authorization without reading members', async () => {
    mocks.authorize.mockRejectedValue(new Error('Missing tenant'));
    await expect(AgentMembersPage({ params })).rejects.toThrow('Missing tenant');
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('renders attributed members without any claim link, count or attention signal', async () => {
    mocks.read.mockResolvedValue({
      members: [{ memberId: 'member-1', name: 'Arta', memberNumber: 'MEM-1' }],
      search: undefined,
    });
    const { container } = render(await AgentMembersPage({ params }));
    expect(screen.getByTestId('agent-member-row')).toHaveTextContent('Arta');
    expect(container.querySelector('a[href*="claims"]')).toBeNull();
    expect(screen.queryByTestId('agent-claims-queue-cta')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-attention-queue')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-member-attention-badge')).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/claim/i);
  });

  it('places search and results below the Members heading and CRM after the results', async () => {
    mocks.read.mockResolvedValue({
      members: [{ memberId: 'member-1', name: 'Arta', memberNumber: 'MEM-1' }],
    });
    render(await AgentMembersPage({ params }));

    const heading = screen.getByRole('heading', { level: 1, name: 'nav.office.members' });
    const filterBar = screen.getByRole('searchbox').closest('[data-slot="filter-bar"]');
    const list = screen.getByTestId('agent-members-list');
    const crm = screen.getByRole('link', { name: 'agent.crm' });

    expect(heading.closest('[data-slot="page-head"]')?.nextElementSibling).toBe(filterBar);
    expect(filterBar?.nextElementSibling).toBe(list);
    expect(list.nextElementSibling).toBe(crm);
    expect(crm).toHaveAttribute('href', '/agent/crm');
    expect(screen.queryByTestId('agent-members-cta')).not.toBeInTheDocument();
  });

  it('offers a quiet clear-search link even when the search finds no members', async () => {
    mocks.read.mockResolvedValue({ members: [], search: 'Arta' });
    render(await AgentMembersPage({ params, searchParams: Promise.resolve({ q: 'Arta' }) }));

    const clear = screen.getByRole('link', {
      name: 'agent-members.members.cockpit.my_members_cta',
    });
    expect(clear).toHaveAttribute('href', '/agent/members');
    expect(clear).toHaveAttribute('data-variant', 'ghost');
    expect(screen.getByTestId('agent-members-no-results')).toBeVisible();
  });

  it('links each row once with the id as one encoded segment', async () => {
    mocks.read.mockResolvedValue({
      members: [
        { memberId: 'member 1#a?b', name: 'Arta', memberNumber: 'MEM-1' },
        { memberId: 'member-2', name: 'Besa', memberNumber: null },
      ],
      search: undefined,
    });
    render(await AgentMembersPage({ params }));

    const nameLinks = screen.getAllByTestId('agent-member-link');

    expect(nameLinks).toHaveLength(2);
    expect(screen.getAllByRole('link').filter(link => link.closest('tr'))).toEqual(nameLinks);
    expect(nameLinks[0]).toHaveAttribute('href', '/agent/members/member%201%23a%3Fb');
    expect(nameLinks[1]).toHaveAttribute('href', '/agent/members/member-2');
    expect(screen.getByTestId('agent-members-ready')).toBeInTheDocument();
  });

  it('renders no detail link for dot or empty ids but keeps their rows readable', async () => {
    mocks.read.mockResolvedValue({
      members: [
        { memberId: '.', name: 'Dita', memberNumber: 'MEM-3' },
        { memberId: '..', name: 'Edi', memberNumber: null },
        { memberId: '', name: 'Fatos', memberNumber: 'MEM-5' },
        { memberId: 'member-2', name: 'Besa', memberNumber: null },
      ],
      search: undefined,
    });
    const { container } = render(await AgentMembersPage({ params }));

    expect(screen.getAllByTestId('agent-member-row')).toHaveLength(4);
    const nameLinks = screen.getAllByTestId('agent-member-link');
    expect(nameLinks).toHaveLength(1);
    expect(nameLinks[0]).toHaveAttribute('href', '/agent/members/member-2');

    const plainNames = screen.getAllByTestId('agent-member-name');
    expect(plainNames).toHaveLength(3);
    expect(plainNames.map(name => name.textContent)).toEqual(['Dita', 'Edi', 'Fatos']);
    expect(plainNames.every(name => name.closest('a') === null)).toBe(true);

    const hrefs = Array.from(container.querySelectorAll('tbody a')).map(a =>
      a.getAttribute('href')
    );
    expect(hrefs).toEqual(['/agent/members/member-2']);
    expect(container.querySelector('a[href="/agent/members/"]')).toBeNull();
    expect(container.querySelector('a[href="/agent/members/."]')).toBeNull();
    expect(container.querySelector('a[href="/agent/members/.."]')).toBeNull();
  });
});

it.each(['sq', 'mk'])('uses the Members key for the %s browser title', async locale => {
  const metadata = await generateMetadata({
    params: Promise.resolve({ locale }),
  });
  expect(metadata.title).toBe('nav.office.members');
});

it('retains the Members search on the link to the profile', async () => {
  mocks.authorize.mockResolvedValue({ session: { user: { role: 'agent' } }, authority: {} });
  mocks.read.mockResolvedValue({
    members: [{ memberId: 'one', name: 'Arta', memberNumber: null }],
    search: 'Arta & Besa',
  });
  render(await AgentMembersPage({ params: Promise.resolve({ locale: 'mk' }) }));
  expect(screen.getByTestId('agent-member-link')).toHaveAttribute(
    'href',
    '/agent/members/one?q=Arta+%26+Besa'
  );
});
