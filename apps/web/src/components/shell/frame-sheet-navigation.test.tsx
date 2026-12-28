import { state } from './role-shell.mocks.setup';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoleShell } from './admin-role-shell';
import { AgentRoleShell } from './agent-role-shell';
import { MemberRoleShell } from './member-role-shell';
import { StaffRoleShell } from './staff-role-shell';

const user = (role: string) => ({ id: 'u', role, name: 'Person', email: 'p@example.com' });
const RIGHTS = { canAccessUsers: true, canReadAnalytics: true };
/** People whose menus hold every kind of entry: own pages, other portals, the website. */
const SHELLS: Readonly<Record<string, () => ReactElement>> = {
  staff: () => (
    <StaffRoleShell user={user('agent')} adminAccess>
      Page
    </StaffRoleShell>
  ),
  agent: () => (
    <AgentRoleShell user={user('super_admin')} agentTier="office">
      Page
    </AgentRoleShell>
  ),
  admin: () => (
    <AdminRoleShell user={{ ...user('admin'), capabilities: RIGHTS }} tenantSelector={null}>
      Page
    </AdminRoleShell>
  ),
  member: () => <MemberRoleShell user={user('member')}>Page</MemberRoleShell>,
};

const ACCOUNT_LINKS: Readonly<Record<string, readonly string[]>> = {
  staff: ['/agent/settings', '/admin/overview', '/agent/members', '/'],
  agent: ['/admin/account', '/admin/overview', '/'],
  admin: ['/admin/account', '/'],
  member: ['/'],
};

const SHEET_LINKS: Readonly<Record<string, readonly string[]>> = {
  staff: ['/staff/settings', '/staff/claims', '/staff/support-handoffs'],
  agent: ['/admin/settings', '/agent/workspace'],
  admin: [
    '/admin/leads',
    '/admin/branches',
    '/admin/failed-deliveries',
    '/admin/crm',
    '/admin/analytics',
    '/admin/audit-log',
    '/admin/overview',
    '/admin/claims',
    '/admin/users',
    '/admin/sponsors',
  ],
  member: [
    '/member/claims/new',
    '/member/membership',
    '/member/settings',
    '/member',
    '/member/claims',
    '/member/documents',
    '/member/help',
  ],
};

const more = () =>
  within(screen.getByTestId('role-shell-bottom-nav')).getByRole('button', { name: 'more' });
function compareHref(left: string | null, right: string | null) {
  const first = String(left);
  const second = String(right);
  if (first < second) return -1;
  return first === second ? 0 : 1;
}

async function openSheet() {
  const action = userEvent.setup();
  await action.click(more());
  return { action, sheet: await screen.findByRole('dialog') };
}
async function openAccount() {
  const { action, sheet } = await openSheet();
  await action.click(within(sheet).getByTestId('sidebar-user-menu-button'));
  const links = within(await screen.findByRole('menu'))
    .getAllByRole('menuitem')
    .filter(entry => entry.hasAttribute('href'));
  return { action, links };
}
async function expectPageHasFocus() {
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  // Neither hidden behind a sheet nor put back on its button a moment later.
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(screen.getByRole('main')).toHaveFocus();
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  state.pathname = '/elsewhere';
  state.query = '';
  state.mobile = true;
});

describe.each(Object.entries(SHELLS))('leaving the open sheet of the %s pages', (name, shell) => {
  it.each(SHEET_LINKS[name])('closes the sheet for %s and gives the page focus', async href => {
    render(shell());
    const { action, sheet } = await openSheet();
    const links = within(sheet).getAllByRole('link');
    expect(links.map(link => link.getAttribute('href')).sort(compareHref)).toEqual(
      [...SHEET_LINKS[name]].sort(compareHref)
    );
    await action.click(links.find(link => link.getAttribute('href') === href)!);
    await expectPageHasFocus();
  });

  it.each(
    ACCOUNT_LINKS[name].flatMap(href => [
      { href, input: 'pointer' },
      { href, input: 'keyboard' },
    ])
  )('closes the account for $href by $input', async ({ href, input }) => {
    render(shell());
    const { action, links } = await openAccount();
    expect(links.map(link => link.getAttribute('href'))).toEqual(ACCOUNT_LINKS[name]);
    const link = links.find(entry => entry.getAttribute('href') === href)!;
    if (input === 'keyboard') {
      link.focus();
      await action.keyboard('{Enter}');
    } else {
      await action.click(link);
    }
    await expectPageHasFocus();
  });
});

describe('the page that arrives', () => {
  it('takes the focus in the frame of another portal too', async () => {
    const view = render(SHELLS.staff());
    const { action, links } = await openAccount();
    await action.click(links.find(link => link.getAttribute('href') === '/admin/overview')!);
    await expectPageHasFocus();
    const before = screen.getByRole('main');
    state.pathname = '/admin/overview';
    view.rerender(SHELLS.admin());
    const page = screen.getByRole('main');
    expect(page).not.toBe(before);
    expect(page).toHaveFocus();
    page.blur();
    expect(page).not.toHaveAttribute('tabindex');
  });

  it('leaves the focus alone without a sheet, and the sheet open for a new tab', async () => {
    const view = render(SHELLS.admin());
    state.pathname = '/admin/claims';
    view.rerender(SHELLS.admin());
    expect(screen.getByRole('main')).not.toHaveFocus();
    // A stray click on the page takes no focus: the region holds it only after a sheet.
    expect(screen.getByRole('main')).not.toHaveAttribute('tabindex');
    const { links } = await openAccount();
    fireEvent.click(links[0], { metaKey: true });
    expect(document.querySelector('[data-frame-sheet]')).toBeInTheDocument();
  });
});
