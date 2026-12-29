import { state } from './role-shell.mocks.setup';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoleShell } from './admin-role-shell';
import { AgentRoleShell } from './agent-role-shell';
import { StaffRoleShell } from './staff-role-shell';

/* An extra grant opens a portal to a person of another role (effective-portal-access.ts). These are
   the destinations main gave each role in each portal before the frame, written out by hand. */
const ACCOUNT: Readonly<Record<string, readonly string[]>> = {
  member: ['/member/settings'],
  promoter: ['/member/settings'],
  agent: ['/agent/settings', '/agent/members'],
  staff: ['/staff/settings'],
  branch_manager: ['/staff/settings'],
  admin: ['/admin/account', '/admin/overview'],
  tenant_admin: ['/admin/account', '/admin/overview'],
  super_admin: ['/admin/account', '/admin/settings', '/admin/overview'],
};
const ROLES = Object.keys(ACCOUNT);
const ADMINS = new Set(['admin', 'tenant_admin', 'super_admin']);
const WEBSITE = '/';

const STAFF_QUEUES = ['/staff/claims', '/staff/support-handoffs', '/staff/settings'];
const onStaffPages = (role: string, extraPages: readonly string[]) => [
  ...STAFF_QUEUES,
  ...(role === 'staff' ? ['/staff/crm', '/staff/sponsors'] : []),
  ...ACCOUNT[role],
  ...extraPages,
];

const AGENT_TIERS: Readonly<Record<string, readonly string[]>> = {
  standard: [],
  pro: ['/agent/leads'],
  office: ['/agent/leads', '/agent/sponsors'],
};
function agentLogo(role: string) {
  if (ADMINS.has(role)) return '/admin';
  return role === 'agent' ? '/agent' : '/member';
}
const onAgentPages = (role: string, tier: string) => [
  '/agent/workspace',
  agentLogo(role),
  ...(role === 'agent' ? ['/agent/clients', '/agent/commissions', ...AGENT_TIERS[tier]] : []),
  ...ACCOUNT[role],
];

const BRANCH = 'branch-a';
const EVERY_ADMIN = ['/admin/claims', '/admin/leads'];
const ADMIN_PAGES = [
  '/admin/branches',
  '/admin/sponsors',
  '/admin/crm',
  '/admin/failed-deliveries',
];
function adminPagesOf(role: string) {
  if (role === 'branch_manager')
    return [`/admin/branches/${BRANCH}`, '/admin/sponsors', '/admin/crm'];
  if (!ADMINS.has(role)) return [];
  return [...ADMIN_PAGES, role === 'super_admin' ? '/admin/settings' : '/admin/audit-log'];
}
// Main's admin pages offered the person's own page there, and no way to another portal.
const onAdminPages = (role: string, extraPages: readonly string[]) => [
  ...EVERY_ADMIN,
  ...(role === 'branch_manager' ? [] : ['/admin/overview']),
  ...adminPagesOf(role),
  ...extraPages,
  ACCOUNT[role][0],
];

const pathsIn = (scope: HTMLElement, role: 'link' | 'menuitem' = 'link') =>
  within(scope)
    .queryAllByRole(role)
    .flatMap(entry => entry.getAttribute('href')?.split('?')[0] ?? []);

/** Every destination of the frame: the logo, the places, "more" and the account. */
async function destinations(shell: ReactElement, layout: 'desktop' | 'mobile') {
  const mobile = layout === 'mobile';
  state.mobile = mobile;
  const action = userEvent.setup();
  render(shell);
  const bar = screen.getByRole('banner');
  const found = [pathsIn(bar)];
  let account = bar;
  if (mobile) {
    await action.click(
      within(screen.getByTestId('role-shell-bottom-nav')).getByRole('button', { name: 'more' })
    );
    account = await screen.findByRole('dialog');
    found.push(pathsIn(account));
  } else {
    const more = within(within(bar).getByRole('navigation')).queryByRole('button', {
      name: 'more',
    });
    if (more) {
      await action.click(more);
      found.push(pathsIn(await screen.findByRole('menu'), 'menuitem'));
      await action.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    }
  }
  await action.click(within(account).getByTestId('sidebar-user-menu-button'));
  const own = pathsIn(await screen.findByRole('menu'), 'menuitem');
  // Nothing stands twice in the account menu.
  expect(own).toEqual([...new Set(own)]);
  cleanup();
  return new Set([...found.flat(), ...own]);
}

const user = (role: string) => ({ id: 'u', role, name: 'Person', email: 'p@example.com' });
const pairs = <T,>(others: readonly T[]) =>
  ROLES.flatMap(role => others.map(other => [role, other] as const));

async function expectDestinations(shell: ReactElement, expected: readonly string[]) {
  for (const layout of ['desktop', 'mobile'] as const) {
    expect(await destinations(shell, layout)).toEqual(new Set([...expected, WEBSITE]));
  }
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

describe('every role in every office portal keeps the destinations it had', () => {
  it.each(pairs([false, true]))('staff pages: %s, admin grant %s', async (role, adminAccess) => {
    await expectDestinations(
      <StaffRoleShell user={user(role)} adminAccess={adminAccess}>
        Page
      </StaffRoleShell>,
      onStaffPages(role, adminAccess ? ['/admin/overview'] : [])
    );
  });

  it.each(pairs(['standard', 'pro', 'office']))('agent pages: %s, tier %s', async (role, tier) => {
    await expectDestinations(
      <AgentRoleShell user={user(role)} agentTier={tier}>
        Page
      </AgentRoleShell>,
      onAgentPages(role, tier)
    );
  });

  it.each(pairs([false, true]))('admin pages: %s, people and figures %s', async (role, rights) => {
    const branchId = role === 'branch_manager' ? BRANCH : null;
    // Failed deliveries and the like follow the role; people and figures follow the capability.
    const capabilities = { canAccessUsers: rights, canReadAnalytics: rights };
    await expectDestinations(
      <AdminRoleShell user={{ ...user(role), branchId, capabilities }} tenantSelector={null}>
        Page
      </AdminRoleShell>,
      onAdminPages(role, rights ? ['/admin/users', '/admin/analytics'] : [])
    );
  });
});
