import { state } from './role-shell.mocks.setup';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const more = () =>
  within(screen.getByTestId('role-shell-bottom-nav')).getByRole('button', { name: 'more' });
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

describe.each(Object.entries(SHELLS))('leaving the open sheet of the %s pages', (_name, shell) => {
  it('closes it for every place and gives the page the focus', async () => {
    render(shell());
    const { sheet } = await openSheet();
    const count = within(sheet).getAllByRole('link').length;
    cleanup();
    expect(count).toBeGreaterThan(1);
    for (let index = 0; index < count; index += 1) {
      render(shell());
      const opened = await openSheet();
      await opened.action.click(within(opened.sheet).getAllByRole('link')[index]);
      await expectPageHasFocus();
      cleanup();
    }
  });

  it.each(ACCOUNT_LINKS[_name])('closes the account for %s by pointer and by key', async href => {
    for (const byKey of [false, true]) {
      render(shell());
      const { action, links } = await openAccount();
      expect(links.map(link => link.getAttribute('href'))).toEqual(ACCOUNT_LINKS[_name]);
      const link = links.find(entry => entry.getAttribute('href') === href)!;
      if (byKey) {
        link.focus();
        await action.keyboard('{Enter}');
      } else {
        await action.click(link);
      }
      await expectPageHasFocus();
      cleanup();
    }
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
