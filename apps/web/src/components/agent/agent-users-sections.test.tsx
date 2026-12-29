import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentUsersSections } from './agent-users-sections';

// Mock routing
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

// Mock next-intl
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () => (key: string, values?: Record<string, string | number>) => {
    const translations: Record<string, string> = {
      'headers.user': 'User',
      'headers.status': 'Status',
      'headers.plan': 'Plan',
      'headers.period_end': 'Expires',
      'headers.actions': 'Actions',
      'sections.attention': 'Needs Attention',
      'sections.all': 'All Members',
      view_profile: 'View Profile',
      empty: 'The list is empty.',
      filteredEmpty: 'No results match.',
      expandAll: `Shfaq të gjithë (${values?.count})`,
    };
    return translations[key] || key;
  },
}));

vi.mock('@interdomestik/ui/components/avatar', () => ({
  Avatar: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AvatarFallback: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  AvatarImage: () => null,
}));

vi.mock('@interdomestik/ui/components/badge', () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

const mockUsers = [
  {
    id: 'user-1',
    name: 'John Doe',
    email: 'john@example.com',
    role: 'user',
    image: null,
    agentId: 'agent-1',
    createdAt: new Date('2024-01-15'),
    unreadCount: 2,
    alertLink: '/member/claims/123',
  },
  {
    id: 'user-2',
    name: 'Jane Smith',
    email: 'jane@example.com',
    role: 'user',
    image: null,
    agentId: 'agent-1',
    createdAt: new Date('2024-01-10'),
  },
];

describe('AgentUsersSections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders empty state when no users', () => {
    render(<AgentUsersSections canOpenProfiles users={[]} />);
    expect(screen.getByTestId('agent-clients-empty')).toHaveTextContent('The list is empty.');
  });

  it.each(['sponsor', 'subscription', 'none'] as const)(
    'shows the supplied %s source label',
    membershipSource => {
      render(
        <AgentUsersSections canOpenProfiles users={[{ ...mockUsers[0], membershipSource }]} />
      );
      expect(screen.getByText(`headers.source: source.${membershipSource}`)).toBeInTheDocument();
    }
  );

  it('renders both membership tones inside the agent theme with their source and values', () => {
    render(
      <AgentUsersSections
        canOpenProfiles
        users={[
          { ...mockUsers[0], unreadCount: 0, membershipSource: 'none' },
          {
            ...mockUsers[1],
            membershipSource: 'subscription',
            subscription: {
              status: 'active',
              planId: 'standard',
              currentPeriodStart: new Date('2026-11-08T10:00:00Z'),
              currentPeriodEnd: new Date('2027-11-08T10:00:00Z'),
            },
          },
        ]}
      />
    );

    const [withoutMembership, activeMember] = screen.getAllByTestId('agent-client-row');
    for (const [row, label, tone] of [
      [withoutMembership, 'none', 'waiting'],
      [activeMember, 'active', 'done'],
    ] as const) {
      const status = within(row).getByText(label).closest('[data-slot="status"]');
      expect(status).toHaveAttribute('data-tone', tone);
      expect(status?.closest('[data-wp18-theme]')).toHaveAttribute('data-wp18-theme', 'agent');
      expect(status?.querySelector('[data-slot="status-mark"]')).toHaveAttribute(
        'aria-hidden',
        'true'
      );
    }
    expect(within(withoutMembership).getByText('headers.source: source.none')).toBeVisible();
    expect(within(withoutMembership).getAllByRole('cell', { name: '-' })).toHaveLength(2);
    expect(within(activeMember).getByText('headers.source: source.subscription')).toBeVisible();
    expect(within(activeMember).getByRole('cell', { name: 'standard' })).toBeVisible();
    expect(within(activeMember).getByRole('cell', { name: '07.11.2027' })).toBeVisible();
  });

  it('renders user names', () => {
    render(<AgentUsersSections canOpenProfiles users={mockUsers} />);
    expect(screen.getByText('John Doe')).toBeInTheDocument();
  });

  it('renders section headers', () => {
    render(<AgentUsersSections canOpenProfiles users={mockUsers} />);
    expect(screen.getByText('Needs Attention')).toBeInTheDocument();
    expect(screen.getByText('All Members')).toBeInTheDocument();
  });

  it('renders view profile buttons', () => {
    render(<AgentUsersSections canOpenProfiles users={mockUsers} />);
    const profileButtons = screen.getAllByText('View Profile');
    expect(profileButtons.length).toBeGreaterThan(0);
  });

  it('links a plain client id to its profile unchanged', () => {
    render(<AgentUsersSections canOpenProfiles users={[mockUsers[1]]} />);
    expect(screen.getByRole('link', { name: 'View Profile' })).toHaveAttribute(
      'href',
      '/agent/clients/user-2'
    );
  });

  it('renders the name without a profile link when the detail page does not admit the session', () => {
    render(<AgentUsersSections canOpenProfiles={false} users={[mockUsers[1]]} />);
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('encodes the client id as one path segment in the profile link', () => {
    render(
      <AgentUsersSections canOpenProfiles users={[{ ...mockUsers[1], id: 'user 2#frag?x=1' }]} />
    );
    const link = screen.getByRole('link', { name: 'View Profile' });
    expect(link).toHaveAttribute('href', '/agent/clients/user%202%23frag%3Fx%3D1');
    expect(link.getAttribute('href')).not.toMatch(/[ #?]/);
  });

  it.each([
    ['the static new page', 'new'],
    ['a dot segment', '.'],
    ['a parent dot segment', '..'],
    ['an empty segment', ''],
  ])('keeps the row but renders no profile link for an id that would open %s', (_case, id) => {
    render(<AgentUsersSections canOpenProfiles users={[{ ...mockUsers[1], id }]} />);
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryByText('View Profile')).not.toBeInTheDocument();
    // Only the section toggle remains: no empty action button is left behind.
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('still links ids that only contain new or dots alongside other characters', () => {
    render(
      <AgentUsersSections
        canOpenProfiles
        users={[
          { ...mockUsers[1], id: 'new-1' },
          { ...mockUsers[1], id: '...' },
        ]}
      />
    );
    const hrefs = screen
      .getAllByRole('link', { name: 'View Profile' })
      .map(link => link.getAttribute('href'));
    expect(hrefs).toEqual(['/agent/clients/new-1', '/agent/clients/...']);
  });

  it('links only the addressable rows when unreachable ids are mixed in', () => {
    render(
      <AgentUsersSections
        canOpenProfiles
        users={[mockUsers[1], { ...mockUsers[1], id: 'new' }, { ...mockUsers[1], id: '..' }]}
      />
    );
    expect(screen.getAllByText('Jane Smith')).toHaveLength(3);
    const links = screen.getAllByRole('link', { name: 'View Profile' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/agent/clients/user-2');
  });

  it('renders table headers', () => {
    render(<AgentUsersSections canOpenProfiles users={mockUsers} />);
    expect(screen.getByRole('columnheader', { name: 'User' })).toBeInTheDocument();
    expect(screen.getByText('Actions')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'User' });
    const row = within(table).getByRole('row', { name: /john@example.com/i });
    expect(within(row).getByRole('link', { name: 'View Profile' })).toHaveAttribute(
      'href',
      '/agent/clients/user-1'
    );
    expect(screen.getAllByText('john@example.com')).toHaveLength(1);
  });

  it('keeps the same client rows, cell contents and links from desktop to phone', () => {
    const users = mockUsers.map(person => ({ ...person, unreadCount: 0 }));
    vi.stubGlobal('innerWidth', 1440);
    try {
      const { rerender } = render(<AgentUsersSections canOpenProfiles users={users} />);
      const rows = screen.getAllByTestId('agent-client-row');
      const cells = rows.map(row => within(row).getAllByRole('cell'));
      expect(rows).toHaveLength(2);
      for (const width of [390, 320]) {
        vi.stubGlobal('innerWidth', width);
        window.dispatchEvent(new Event('resize'));
        rerender(<AgentUsersSections canOpenProfiles users={users} />);
        const resized = screen.getAllByTestId('agent-client-row');
        expect(resized).toHaveLength(rows.length);
        resized.forEach((row, index) => {
          expect(row).toBe(rows[index]);
          expect(within(row).getAllByRole('cell')).toEqual(cells[index]);
          expect(within(row).getByText(users[index].email)).toBeVisible();
          expect(within(row).getByRole('link', { name: 'View Profile' })).toHaveAttribute(
            'href',
            `/agent/clients/${users[index].id}`
          );
        });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('formats expiry using the page locale instead of the browser default', () => {
    render(
      <AgentUsersSections
        canOpenProfiles
        users={[
          {
            ...mockUsers[0],
            subscription: {
              status: 'active',
              planId: 'standard',
              currentPeriodStart: new Date('2026-11-08T10:00:00Z'),
              currentPeriodEnd: new Date('2027-11-08T10:00:00Z'),
            },
          },
        ]}
      />
    );
    expect(screen.getByText('07.11.2027')).toBeInTheDocument();
  });
});

it('retains the Clients search on the link to a profile', () => {
  render(<AgentUsersSections canOpenProfiles users={[mockUsers[1]]} search="Jane & Doe" />);
  expect(screen.getByRole('link', { name: 'View Profile' })).toHaveAttribute(
    'href',
    '/agent/clients/user-2?search=Jane+%26+Doe'
  );
});
