import { mockAgents, mockUsers } from './__tests__/users-table-fixtures';
import { updateUserAgent } from '@/actions/admin-users';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UsersTable } from './users-table';
import { UsersSections } from './users-sections';

const TEST_URL_ORIGIN = 'https://test.local';

const { renderAssignmentOptions } = vi.hoisted(() => ({
  renderAssignmentOptions: vi.fn(),
}));

vi.mock('@interdomestik/ui/components/select', async importOriginal => {
  const mod = await importOriginal<typeof import('@interdomestik/ui/components/select')>();
  return {
    ...mod,
    SelectContent: (props: React.ComponentProps<typeof mod.SelectContent>) => {
      renderAssignmentOptions();
      return <mod.SelectContent {...props} />;
    },
  };
});

const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'scrollIntoView'
);
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});
afterAll(() => {
  if (originalScrollIntoView) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});

async function openAssignment(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  return screen.findByRole('listbox');
}

async function closeAssignment(listbox: HTMLElement) {
  fireEvent.keyDown(listbox, { key: 'Escape' });
  await waitFor(() => expect(listbox).not.toBeInTheDocument());
}

describe('UsersTable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('preserves saved selections and defers closed option trees until a row receives focus', () => {
    const users = [
      { ...mockUsers[0], agentId: mockAgents[0].id },
      { ...mockUsers[0], id: 'unassigned-member' },
    ];
    render(<UsersTable users={users} agents={mockAgents} />);

    const controls = screen.getAllByRole('combobox');
    expect(controls).toHaveLength(2);
    expect(renderAssignmentOptions).not.toHaveBeenCalled();
    expect(controls[0]).toHaveTextContent(mockAgents[0].name);
    expect(controls[1]).toHaveTextContent('Company-owned');

    act(() => controls[0].focus());
    expect(renderAssignmentOptions).toHaveBeenCalledTimes(1);
  });

  it('opens on Arrow Down, cancels on Escape, and writes once after a committed choice', async () => {
    render(<UsersTable users={[mockUsers[0]]} agents={mockAgents} />);
    const trigger = screen.getByRole('combobox', { name: 'Assigned agent for John Doe' });
    act(() => trigger.focus());

    await closeAssignment(await openAssignment(trigger));
    expect(trigger).toHaveTextContent('Company-owned');
    expect(updateUserAgent).not.toHaveBeenCalled();

    await openAssignment(trigger);
    const option = screen.getByRole('option', { name: mockAgents[0].name });
    vi.mocked(updateUserAgent).mockResolvedValueOnce({ success: true });
    fireEvent.keyDown(option, { key: 'Enter' });
    await waitFor(() => {
      expect(updateUserAgent).toHaveBeenCalledExactlyOnceWith(mockUsers[0].id, mockAgents[0].id);
    });
  });

  it('retains agent choices for Agent rows which also carry member capability', async () => {
    render(<UsersSections users={[mockUsers[1]]} agents={mockAgents} />);
    const triggers = screen.getAllByRole('combobox', { name: 'Assigned agent for Jane Agent' });
    expect(triggers).toHaveLength(2);
    for (const trigger of triggers) {
      const listbox = await openAssignment(trigger);
      expect(screen.getByRole('option', { name: 'Agent Smith' })).toBeInTheDocument();
      await closeAssignment(listbox);
    }
    expect(screen.getAllByText('10.01.2024')).toHaveLength(2);
  });

  it.each(['staff', 'admin'])(
    'renders real %s sections identically without agent choices',
    role => {
      const users = [{ ...mockUsers[1], role }];
      const view = render(<UsersSections users={users} agents={mockAgents} />);
      const baseline = view.container.innerHTML;
      view.rerender(<UsersSections users={users} agents={[]} />);
      expect(view.container.innerHTML).toBe(baseline);
      expect(screen.getByText('Jane Agent')).toBeInTheDocument();
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
      expect(screen.queryByText('Agent Smith')).not.toBeInTheDocument();
    }
  );

  it('preserves full users list query params in profile and alert links', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    const profileLinks = screen.getAllByRole('link', { name: 'View Profile' });
    expect(profileLinks).toHaveLength(2);

    const profileHref = profileLinks[0].getAttribute('href');
    expect(profileHref).toBeTruthy();
    const profileUrl = new URL(profileHref!, TEST_URL_ORIGIN);
    expect(profileUrl.pathname).toBe('/admin/users/user-1');

    // Full query string preserved
    expect(profileUrl.searchParams.get('tenantId')).toBe('tenant_mk');
    expect(profileUrl.searchParams.get('search')).toBe('john');
    expect(profileUrl.searchParams.get('role')).toBe('agent');
    expect(profileUrl.searchParams.get('assignment')).toBe('unassigned');
    expect(profileUrl.searchParams.get('sort')).toBe('name');
    expect(profileUrl.searchParams.get('dir')).toBe('asc');
    expect(profileUrl.searchParams.get('pageSize')).toBe('50');
    expect(profileUrl.searchParams.get('page')).toBe('2');

    const alertLink = screen.getByRole('link', { name: '3 new message(s)' });
    const alertHref = alertLink.getAttribute('href');
    expect(alertHref).toBeTruthy();
    const alertUrl = new URL(alertHref!, TEST_URL_ORIGIN);
    expect(alertUrl.pathname).toBe('/admin/claims/claim-1');

    // Full users list context also preserved
    expect(alertUrl.searchParams.get('tenantId')).toBe('tenant_mk');
    expect(alertUrl.searchParams.get('search')).toBe('john');
    expect(alertUrl.searchParams.get('role')).toBe('agent');
    expect(alertUrl.searchParams.get('assignment')).toBe('unassigned');
    expect(alertUrl.searchParams.get('sort')).toBe('name');
    expect(alertUrl.searchParams.get('dir')).toBe('asc');
    expect(alertUrl.searchParams.get('pageSize')).toBe('50');
    expect(alertUrl.searchParams.get('page')).toBe('2');
  });

  it('opens the unread claim as one encoded segment and offers no alert link for a dot id', () => {
    const alertHrefs = (claimId: string) => {
      const { unmount } = render(
        <UsersTable users={[{ ...mockUsers[0], unreadClaimId: claimId }]} agents={mockAgents} />
      );
      const hrefs = screen
        .queryAllByRole('link', { name: '3 new message(s)' })
        .map(link => new URL(link.getAttribute('href')!, TEST_URL_ORIGIN).pathname);
      unmount();
      return hrefs;
    };

    expect(alertHrefs('case:42')).toEqual(['/admin/claims/case%3A42']);
    expect(alertHrefs('a/b')).toEqual(['/admin/claims/a%2Fb']);
    expect(alertHrefs('..')).toEqual([]);
  });

  it('offers no profile link for a user id URL resolution would collapse', () => {
    render(
      <UsersTable
        users={[mockUsers[1], { ...mockUsers[1], id: '..' }, { ...mockUsers[1], id: '.' }]}
        agents={mockAgents}
      />
    );

    const links = screen.getAllByRole('link', { name: 'View Profile' });
    expect(links).toHaveLength(1);
    expect(new URL(links[0].getAttribute('href')!, TEST_URL_ORIGIN).pathname).toBe(
      '/admin/users/user-2'
    );
  });

  it('keeps an opaque user id with reserved delimiters inside one profile path segment', () => {
    const opaqueId = 'opaque?tab=docs#frag/1 %';
    render(
      <UsersTable users={[mockUsers[1], { ...mockUsers[1], id: opaqueId }]} agents={mockAgents} />
    );

    const [ordinaryLink, opaqueLink] = screen.getAllByRole('link', { name: 'View Profile' });

    const ordinaryUrl = new URL(ordinaryLink.getAttribute('href')!, TEST_URL_ORIGIN);
    expect(ordinaryUrl.pathname).toBe('/admin/users/user-2');
    expect(ordinaryUrl.searchParams.get('search')).toBe('john');
    expect(ordinaryUrl.searchParams.get('tenantId')).toBe('tenant_mk');

    const opaqueHref = opaqueLink.getAttribute('href')!;
    expect(opaqueHref.startsWith('/admin/users/opaque%3Ftab%3Ddocs%23frag%2F1%20%25?')).toBe(true);
    const opaqueUrl = new URL(opaqueHref, TEST_URL_ORIGIN);
    expect(opaqueUrl.pathname).toBe('/admin/users/opaque%3Ftab%3Ddocs%23frag%2F1%20%25');
    expect(decodeURIComponent(opaqueUrl.pathname.split('/').at(-1)!)).toBe(opaqueId);
    expect(opaqueUrl.hash).toBe('');
    expect(opaqueUrl.searchParams.has('tab')).toBe(false);
    expect(opaqueUrl.searchParams.get('search')).toBe('john');
    expect(opaqueUrl.searchParams.get('tenantId')).toBe('tenant_mk');
    expect(opaqueUrl.searchParams.get('role')).toBe('agent');
    expect(opaqueUrl.searchParams.get('page')).toBe('2');
  });

  it('renders table headers', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    expect(screen.getByText('User')).toBeInTheDocument();
    expect(screen.getByText('Role')).toBeInTheDocument();
    expect(screen.getByText('Member / Account ID')).toBeInTheDocument();
    expect(screen.getByText('Assigned Agent')).toBeInTheDocument();
    expect(screen.getByText('Joined')).toBeInTheDocument();
  });

  it('shows member numbers for membership-backed rows and account ids for operator rows', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    expect(screen.getByText('MEM-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('user-2')).toBeInTheDocument();
  });

  it('shows a tenant review badge for users pending later classification', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    expect(screen.getByText('Tenant review pending')).toBeInTheDocument();
  });

  it('renders user names', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    expect(screen.getByText('John Doe')).toBeInTheDocument();
    expect(screen.getByText('Jane Agent')).toBeInTheDocument();
  });

  it('renders user emails', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    expect(screen.getByText('john@example.com')).toBeInTheDocument();
    expect(screen.getByText('jane@example.com')).toBeInTheDocument();
  });

  it('renders user roles', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    expect(screen.getByText('Member')).toBeInTheDocument();
    expect(screen.getByText('Agent')).toBeInTheDocument();
  });

  it('renders view profile buttons', () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    const profileButtons = screen.getAllByText('View Profile');
    expect(profileButtons).toHaveLength(2);
  });

  it('renders empty state when no users', () => {
    render(<UsersTable users={[]} agents={mockAgents} showEmptyState />);

    expect(screen.getByText('No users found')).toBeInTheDocument();
  });

  it('renders company-owned option for user role', async () => {
    render(<UsersTable users={mockUsers} agents={mockAgents} />);

    await openAssignment(screen.getByRole('combobox', { name: 'Assigned agent for John Doe' }));
    expect(screen.getByRole('option', { name: 'Company-owned' })).toBeInTheDocument();
  });

  it('names each assignment control for the account in its row', () => {
    render(
      <UsersTable
        users={[
          mockUsers[0],
          { ...mockUsers[0], id: 'member-2', name: null, email: 'member2@example.com' },
        ]}
        agents={mockAgents}
      />
    );

    const namedRow = screen.getByRole('row', { name: /John Doe/u });
    const unnamedRow = screen.getByRole('row', { name: /member2@example\.com/u });

    expect(
      within(namedRow).getByRole('combobox', { name: 'Assigned agent for John Doe' })
    ).toBeInTheDocument();
    expect(
      within(unnamedRow).getByRole('combobox', { name: 'Assigned agent for member2@example.com' })
    ).toBeInTheDocument();
  });
});
