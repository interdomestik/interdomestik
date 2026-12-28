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
      no_users: 'No users found',
      expandAll: `Shfaq të gjithë (${values?.count})`,
    };
    return translations[key] || key;
  },
}));

// Mock UI components
vi.mock('@interdomestik/ui', () => ({
  Button: ({
    children,
    asChild: _asChild,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    children: React.ReactNode;
    asChild?: boolean;
  }) => <button {...props}>{children}</button>,
  cn: (...args: (string | undefined | false)[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@interdomestik/ui/components/avatar', () => ({
  Avatar: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AvatarFallback: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  AvatarImage: () => null,
}));

vi.mock('@interdomestik/ui/components/badge', () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock('@interdomestik/ui/components/table', () => ({
  Table: ({ children }: { children: React.ReactNode }) => <table>{children}</table>,
  TableCaption: ({ children }: { children: React.ReactNode }) => <caption>{children}</caption>,
  TableBody: ({ children }: { children: React.ReactNode }) => <tbody>{children}</tbody>,
  TableCell: ({ children }: { children: React.ReactNode }) => <td>{children}</td>,
  TableHead: ({ children }: { children: React.ReactNode }) => <th>{children}</th>,
  TableHeader: ({ children }: { children: React.ReactNode }) => <thead>{children}</thead>,
  TableRow: ({ children }: { children: React.ReactNode }) => <tr>{children}</tr>,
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
    expect(screen.getByText('No users found')).toBeInTheDocument();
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
