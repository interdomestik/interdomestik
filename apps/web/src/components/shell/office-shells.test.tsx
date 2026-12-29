import { state } from './role-shell.mocks.setup';
import { adminSidebarItems } from '@/components/admin/admin-sidebar-items';
import { buildStaffNavigation } from '@/components/staff/staff-navigation';
import { buildDashboardNavigationModel } from '@/hooks/use-dashboard-navigation';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoleShell } from './admin-role-shell';
import { AgentRoleShell } from './agent-role-shell';
import { arrangeOfficeMenu } from './office-menu';
import { StaffRoleShell } from './staff-role-shell';

const user = (role: string) => ({ id: 'u', role, name: 'Person', email: 'p@example.com' });
const staff = (role: string, adminAccess = false) => (
  <StaffRoleShell user={user(role)} adminAccess={adminAccess}>
    Page
  </StaffRoleShell>
);
const agent = (agentTier: string) => (
  <AgentRoleShell user={user('agent')} agentTier={agentTier}>
    Page
  </AgentRoleShell>
);
type Rights = Readonly<{ role: string; branchId?: string | null; people: boolean; stats: boolean }>;
const admin = ({ role, branchId, people, stats }: Rights, tenantSelector: ReactElement | null) => (
  <AdminRoleShell
    user={{
      ...user(role),
      branchId,
      capabilities: { canAccessUsers: people, canReadAnalytics: stats },
    }}
    tenantSelector={tenantSelector}
  >
    Page
  </AdminRoleShell>
);

const hrefs = (scope: HTMLElement, role: 'link' | 'menuitem' = 'link') =>
  within(scope)
    .queryAllByRole(role)
    .map(link => link.getAttribute('href') ?? '');
const pathOf = (href: string) => href.split('?')[0];
const sorted = (...lists: string[][]) => lists.flat().sort((a, b) => a.localeCompare(b));
/** The computer's row is in the document too, only not shown: the phone's button is the dock's. */
const phoneMore = () =>
  within(screen.getByTestId('role-shell-bottom-nav')).getByRole('button', { name: 'more' });

/** What the phone and the computer show, each read from the page. */
async function readMenus(shell: ReactElement) {
  const action = userEvent.setup();
  state.mobile = true;
  render(shell);
  const dock = screen.getByTestId('role-shell-bottom-nav');
  const main = hrefs(dock);
  await action.click(phoneMore());
  const more = hrefs(within(await screen.findByRole('dialog')).getAllByRole('navigation')[0]);
  cleanup();
  state.mobile = false;
  render(shell);
  const top = screen.getByRole('banner').querySelector('nav')!;
  const row = hrefs(top);
  const desktopMore = within(top).queryByRole('button', { name: 'more' });
  let list: string[] = [];
  if (desktopMore) {
    await action.click(desktopMore);
    list = hrefs(await screen.findByRole('menu'), 'menuitem');
  }
  cleanup();
  return { main, more, row, list };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  state.pathname = '/elsewhere';
  state.query = '';
});
afterEach(() => {
  state.mobile = true;
});

const BRANCH = 'branch-a';
const FULL = { people: true, stats: true };
const NONE = { people: false, stats: false };
const ADMIN_CASES: readonly Rights[] = [
  { role: 'admin', ...FULL },
  { role: 'admin', ...NONE },
  { role: 'tenant_admin', ...FULL },
  { role: 'tenant_admin', people: false, stats: true },
  { role: 'super_admin', ...FULL },
  { role: 'staff', ...FULL },
  { role: 'agent', ...FULL },
  { role: 'member', people: true, stats: false },
  { role: 'branch_manager', branchId: BRANCH, people: false, stats: true },
  { role: 'branch_manager', branchId: BRANCH, ...FULL },
  { role: 'branch_manager', branchId: null, people: true, stats: false },
  { role: 'branch_manager', branchId: ' ', ...NONE },
];

describe('office menus against the source of each right', () => {
  it.each(ADMIN_CASES)(
    'admin pages: $role, branch $branchId, people $people, analytics $stats',
    async rights => {
      const { main, more, row, list } = await readMenus(admin(rights, null));
      const admitted = adminSidebarItems(rights.role, rights.branchId, {
        canAccessUsers: rights.people,
        canReadAnalytics: rights.stats,
      }).map(item => pathOf(item.href));
      expect(sorted([...new Set([...main, ...more])])).toEqual(sorted([...new Set(admitted)]));
      expect([row, list]).toEqual([main, more.filter(href => !main.includes(href))]);
    }
  );

  it.each(['staff', 'branch_manager'])('staff pages: %s', async role => {
    const { main, more, row, list } = await readMenus(staff(role));
    const key = (name: string) => name;
    const admitted = buildStaffNavigation({ role, tNav: key, tClaims: key }).map(i => i.href);
    expect(sorted(main, more)).toEqual(sorted(admitted, ['/staff/settings']));
    expect([row, list]).toEqual([main, more]);
  });

  it.each(['standard', 'pro', 'office'])('agent pages: %s', async agentTier => {
    const { main, more, row, list } = await readMenus(agent(agentTier));
    const { agentItems } = buildDashboardNavigationModel({ t: k => k, role: 'agent', agentTier });
    const own = ['/agent/workspace', '/agent/settings'];
    expect(sorted(main, more)).toEqual(
      sorted(
        agentItems.map(item => item.href),
        own
      )
    );
    expect([row, list]).toEqual([main, more]);
  });
});

describe('the places of the standard', () => {
  it('gives the branch manager exactly this list', async () => {
    const rights = { role: 'branch_manager', branchId: BRANCH, people: false, stats: true };
    const { main, more } = await readMenus(admin(rights, null));
    expect(main).toEqual([
      `/admin/branches/${BRANCH}`,
      '/admin/claims',
      '/admin/leads',
      '/admin/sponsors',
    ]);
    expect(more).toEqual(['/admin/crm', '/admin/analytics', `/admin/branches/${BRANCH}`]);
  });

  it('gives the tenant admin exactly this list', async () => {
    const { main, more } = await readMenus(admin({ role: 'tenant_admin', ...FULL }, null));
    expect(main).toEqual(['/admin/overview', '/admin/claims', '/admin/users', '/admin/sponsors']);
    expect(more).toEqual([
      '/admin/leads',
      '/admin/branches',
      '/admin/failed-deliveries',
      '/admin/crm',
      '/admin/analytics',
      '/admin/audit-log',
    ]);
  });

  it.each([
    [
      'admin without people',
      () => admin({ role: 'admin', people: false, stats: true }, null),
      ['/admin/overview', '/admin/claims', '/admin/sponsors'],
    ],
    [
      'branch manager without a branch',
      () => admin({ role: 'branch_manager', branchId: null, ...NONE }, null),
      ['/admin/claims', '/admin/leads'],
    ],
    [
      'branch manager in the staff pages',
      () => staff('branch_manager'),
      ['/staff/claims', '/staff/support-handoffs'],
    ],
    [
      'agent whose tier has no contacts',
      () => agent('standard'),
      ['/agent', '/agent/workspace', '/agent/members'],
    ],
  ])('%s: the place stays empty and nothing moves up', async (_name, shell, main) => {
    expect((await readMenus(shell())).main).toEqual(main);
  });

  it('gives staff and an office agent exactly these lists', async () => {
    expect(await readMenus(staff('staff'))).toMatchObject({
      main: ['/staff/claims', '/staff/support-handoffs', '/staff/sponsors', '/staff/crm'],
      more: ['/staff/settings'],
    });
    expect(await readMenus(agent('office'))).toMatchObject({
      main: ['/agent', '/agent/workspace', '/agent/leads', '/agent/members'],
      more: ['/agent/clients', '/agent/commissions', '/agent/sponsors', '/agent/settings'],
    });
  });

  it('lists an admitted entry that has no place yet instead of losing it', () => {
    const entry = (href: string) => ({ href, title: href, icon: () => null }) as never;
    const { main, more } = arrangeOfficeMenu(
      [entry('/a?x=1'), entry('/new')],
      [{ path: '/a' }, { path: '/refused' }],
      [{ label: 'Group', places: [{ path: '/also-refused' }] }]
    );
    expect(main.map(item => item.href)).toEqual(['/a?x=1']);
    expect(more.map(group => group.entries.map(item => item.href))).toEqual([['/new']]);
  });
});

describe('the bar and the account of the office', () => {
  it('keeps the search and the bell for staff and agents, the chosen tenant for the admin', () => {
    state.mobile = false;
    for (const shell of [staff('staff'), agent('pro')]) {
      render(shell);
      const bar = within(screen.getByRole('banner'));
      expect(bar.getByRole('button', { name: 'Search' })).toBeInTheDocument();
      expect(bar.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
      cleanup();
    }
    state.query = 'tenantId=tenant_ks&search=private';
    render(admin({ role: 'super_admin', ...FULL }, <button>Tenant</button>));
    const bar = within(screen.getByRole('banner'));
    expect(bar.getByRole('button', { name: 'Tenant' })).toBeInTheDocument();
    // No search and no bell exist for the admin yet: their places stay out of the bar.
    expect(bar.queryByRole('button', { name: 'Search' })).not.toBeInTheDocument();
    expect(bar.queryByRole('button', { name: 'Notifications' })).not.toBeInTheDocument();
    for (const href of hrefs(screen.getByTestId('admin-top-navigation'))) {
      expect(href).toMatch(/\?tenantId=tenant_ks$/);
    }
    expect(bar.getByRole('link', { name: 'Interdomestik' })).toHaveAttribute(
      'href',
      '/admin/overview?tenantId=tenant_ks'
    );
  });

  it('leaves the heading to the page', () => {
    for (const shell of [staff('staff'), agent('pro'), admin({ role: 'admin', ...FULL }, null)]) {
      render(shell);
      expect(within(screen.getByRole('banner')).queryByRole('heading')).not.toBeInTheDocument();
      cleanup();
    }
  });

  it.each([
    [true, ['/staff/settings', '/admin/overview', '/']],
    [false, ['/staff/settings', '/']],
  ])('shows staff the admin pages only with that access (%s)', async (access, expected) => {
    for (const mobile of [false, true]) {
      state.mobile = mobile;
      const action = userEvent.setup();
      render(staff('staff', access));
      let scope: HTMLElement = screen.getByRole('banner');
      if (mobile) {
        await action.click(phoneMore());
        scope = await screen.findByRole('dialog');
      }
      await action.click(within(scope).getByTestId('sidebar-user-menu-button'));
      const links = hrefs(await screen.findByRole('menu'), 'menuitem').filter(Boolean);
      expect(links).toEqual(expected);
      cleanup();
    }
  });

  it('marks the one entry of a page, also below it and for the three lists of people', () => {
    state.mobile = false;
    for (const [pathname, query, href] of [
      ['/admin/users', 'role=agent', '/admin/users'],
      ['/admin/users/u1', '', '/admin/users'],
      ['/admin/claims/c1', '', '/admin/claims'],
    ]) {
      state.pathname = pathname;
      state.query = query;
      render(admin({ role: 'admin', ...FULL }, null));
      const marked = screen
        .getByTestId('admin-top-navigation')
        .querySelectorAll('[aria-current="page"]');
      expect([...marked].map(link => link.getAttribute('href'))).toEqual([href]);
      cleanup();
    }
  });
});

it.each(['standard', 'pro', 'office'])('marks existing Contacts on the alias for %s', tier => {
  state.pathname = '/agent/workspace/leads';
  render(agent(tier));
  const dock = within(screen.getByTestId('role-shell-bottom-nav'));
  const contacts = dock.queryByRole('link', { name: 'contacts' });
  if (tier === 'standard') {
    expect(contacts).toBeNull();
  } else {
    expect(contacts).toHaveAttribute('aria-current', 'page');
    expect(contacts).toHaveAttribute('href', '/agent/leads');
  }
});
