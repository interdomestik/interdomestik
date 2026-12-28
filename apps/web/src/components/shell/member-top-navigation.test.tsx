import { state } from './role-shell.mocks.setup';
import { SidebarProvider } from '@interdomestik/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarUserMenu } from '@/components/dashboard/sidebar-user-menu';
import { MemberRoleShell } from './member-role-shell';
import { StaffRoleShell } from './staff-role-shell';

const switchLocale = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-locale-switch', () => ({ useLocaleSwitch: () => switchLocale }));

const user = { id: 'member-1', role: 'member', name: 'Member One', email: 'm@example.com' };
const mount = () =>
  render(
    <MemberRoleShell user={user}>
      <h1>Member page</h1>
    </MemberRoleShell>
  );
const row = () => within(screen.getByTestId('member-top-navigation'));
const languages = async (action: ReturnType<typeof userEvent.setup>) => {
  await action.click(screen.getByRole('menuitem', { name: /language/ }));
  const menu = (await screen.findByRole('menuitem', { name: /Shqip/ })).closest('[role=menu]');
  return within(menu as HTMLElement)
    .getAllByRole('menuitem')
    .map(item => item.textContent?.replace(/[^\p{Script=Latin}\p{Script=Cyrillic}]/gu, ''));
};

beforeEach(() => {
  vi.clearAllMocks();
  state.pathname = '/member';
  state.mobile = false;
});
afterEach(() => {
  state.mobile = true;
});

describe("the member's top row on the computer", () => {
  it('replaces the sidebar and its button, from the width the stylesheet uses', () => {
    const { container } = mount();
    expect(state.breakpoint).toHaveBeenLastCalledWith(900);
    expect(screen.queryByTestId('role-shell-sidebar')).toBeNull();
    expect(container.querySelector('[data-sidebar="trigger"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('is not the row of the staff, which has its own in the same frame', () => {
    render(
      <StaffRoleShell user={{ id: 's', role: 'staff', name: 'S' }} adminAccess={false}>
        Work
      </StaffRoleShell>
    );
    expect(state.breakpoint).toHaveBeenLastCalledWith(900);
    expect(screen.queryByTestId('role-shell-sidebar')).toBeNull();
    expect(screen.getByTestId('staff-top-navigation')).toBeInTheDocument();
    expect(screen.queryByTestId('member-top-navigation')).toBeNull();
  });

  it('lists the five places with their short names', () => {
    mount();
    expect(
      row()
        .getAllByRole('link')
        .map(link => [link.textContent, link.getAttribute('href')])
    ).toEqual([
      ['home', '/member'],
      ['cases', '/member/claims'],
      ['documents', '/member/documents'],
      ['membership', '/member/membership'],
      ['help', '/member/help'],
    ]);
  });

  it.each([
    ['/member', ['/member']],
    ['/member/claims/case-1', ['/member/claims']],
    ['/member/claims/new', ['/member/claims']],
    ['/member/membership/card', ['/member/membership']],
    ['/member/settings', []],
  ])('marks the place of %s', (pathname, expected) => {
    state.pathname = pathname;
    mount();
    expect(
      row()
        .getAllByRole('link')
        .filter(link => link.getAttribute('aria-current') === 'page')
        .map(link => link.getAttribute('href'))
    ).toEqual(expected);
  });

  it('holds settings, every language with Albanian and Macedonian first, and signing out', async () => {
    const action = userEvent.setup();
    mount();
    await action.click(screen.getByRole('button', { name: 'Member One' }));
    expect(screen.getByRole('menuitem', { name: 'settings' })).toHaveAttribute(
      'href',
      '/member/settings'
    );
    expect(await languages(action)).toEqual([
      'Shqip',
      'Македонски',
      'English',
      'Srpski',
      'Deutsch',
    ]);
    // The keyboard chooses: a simulated pointer leaves the submenu on its way to an entry.
    screen.getByRole('menuitem', { name: /Deutsch/ }).focus();
    await action.keyboard('{Enter}');
    expect(switchLocale).toHaveBeenCalledExactlyOnceWith('de');
    await action.click(screen.getByRole('button', { name: 'Member One' }));
    await action.click(screen.getByRole('menuitem', { name: 'logout' }));
    expect(state.logout).toHaveBeenCalledExactlyOnceWith({ locale: 'sq', signOut: state.signOut });
  });

  it.each(['/member/settings', '/member/documents'])(
    'starts a case from the account menu on %s',
    async pathname => {
      state.pathname = pathname;
      const action = userEvent.setup();
      mount();
      await action.click(screen.getByRole('button', { name: 'Member One' }));
      const entries = screen.getAllByRole('menuitem');
      expect(screen.getByRole('menu')).toHaveAttribute('data-wp18-theme', 'member');
      expect(entries[0]).toHaveAccessibleName('newCase');
      expect(entries[0]).toHaveAttribute('href', '/member/claims/new');
      expect(entries[0]).not.toHaveAttribute('aria-current');
      const settings = screen.getByRole('menuitem', { name: 'settings' });
      if (pathname === '/member/settings') expect(settings).toHaveAttribute('aria-current', 'page');
      else expect(settings).not.toHaveAttribute('aria-current');
    }
  );

  it('keeps the order of languages and the entries of the other roles', async () => {
    const action = userEvent.setup();
    render(
      <SidebarProvider>
        <SidebarUserMenu user={{ ...user, role: 'staff' }} />
      </SidebarProvider>
    );
    await action.click(screen.getByRole('button', { name: 'Member One' }));
    expect(screen.queryByRole('menuitem', { name: 'settings' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'newCase' })).toBeNull();
    expect(screen.getByRole('menu')).not.toHaveAttribute('data-wp18-theme');
    expect(await languages(action)).toEqual([
      'English',
      'Shqip',
      'Македонски',
      'Srpski',
      'Deutsch',
    ]);
  });
});
