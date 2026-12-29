import { state } from './role-shell.mocks.setup';
import { SidebarProvider } from '@interdomestik/ui';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarBrand } from '@/components/dashboard/sidebar-brand';
import { localeSwitchHref } from '@/lib/locale-switch-href';
import { AgentRoleShell } from './agent-role-shell';
import moreSheet from './frame-more-sheet.module.css';
import panels from './member-panels.module.css';
import { MemberRoleShell } from './member-role-shell';
import { StaffRoleShell } from './staff-role-shell';

const switchLocale = vi.hoisted(() => vi.fn());
const useLocaleSwitch = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-locale-switch', () => ({ useLocaleSwitch }));

const mountMember = () =>
  render(
    <MemberRoleShell user={{ id: 'member-1', role: 'member', name: 'Member One' }}>
      <h1>Member page</h1>
    </MemberRoleShell>
  );
const themed = () => [...document.querySelectorAll('[data-wp18-theme]')];

beforeEach(() => {
  state.pathname = '/member';
  state.query = '';
  state.locale = 'sq';
  vi.clearAllMocks();
  useLocaleSwitch.mockReturnValue(switchLocale);
});

describe('the WP-18 frame', () => {
  it('themes the member header, dock and sheet, and leaves the page itself alone', async () => {
    mountMember();
    expect(screen.getByRole('banner')).toHaveAttribute('data-wp18-theme', 'member');
    expect(screen.getByTestId('role-shell-bottom-nav')).toHaveAttribute(
      'data-wp18-theme',
      'member'
    );
    expect(screen.getByRole('heading').closest('[data-wp18-theme]')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'more' }));
    expect(screen.getByRole('dialog')).toHaveAttribute('data-wp18-theme', 'member');
  });

  it.each([
    [
      'staff',
      <StaffRoleShell key="staff" user={{ id: 's', role: 'staff', name: 'S' }} adminAccess={false}>
        Work
      </StaffRoleShell>,
    ],
    [
      'agent',
      <AgentRoleShell key="agent" agentTier="pro" user={{ id: 'a', role: 'agent', name: 'A' }}>
        Work
      </AgentRoleShell>,
    ],
  ])('gives the %s pages the same frame under their own name', async (role, shell) => {
    render(shell);
    const dock = within(screen.getByTestId('role-shell-bottom-nav'));
    await userEvent.setup().click(dock.getByRole('button', { name: 'more' }));
    expect(screen.getByRole('dialog')).toHaveAttribute('data-wp18-theme', role);
    expect(new Set(themed().map(part => part.getAttribute('data-wp18-theme')))).toEqual(
      new Set([role])
    );
    expect(screen.getByText('Work').closest('[data-wp18-theme]')).toBeNull();
    expect(screen.getByRole('group', { name: 'language' })).toBeInTheDocument();
  });

  it.each(['more', 'shortcut'])('opens one sheet, with the dock in it, by %s', async way => {
    const user = userEvent.setup();
    mountMember();
    if (way === 'more') await user.click(screen.getByRole('button', { name: 'more' }));
    else await user.keyboard('{Control>}b{/Control}');
    const sheet = screen.getByRole('dialog', { name: 'more' });
    expect(sheet).toHaveClass(moreSheet.sheet);
    const dock = within(within(sheet).getByRole('navigation', { name: 'label' }));
    expect(dock.getAllByRole('link').map(link => link.textContent)).toEqual([
      'home',
      'cases',
      'help',
      'documents',
    ]);
    await user.click(dock.getByRole('button', { name: 'close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps both account menus within the screen, for the staff too', async () => {
    const user = userEvent.setup();
    state.mobile = false;
    const computer = mountMember();
    await user.click(within(screen.getByRole('banner')).getByTestId('sidebar-user-menu-button'));
    expect(screen.getByRole('menu')).toHaveClass(panels.menu);
    await user.keyboard('{Escape}');
    computer.unmount();
    state.mobile = true;
    const member = mountMember();
    await user.click(screen.getByRole('button', { name: 'more' }));
    await user.click(within(screen.getByRole('dialog')).getByTestId('sidebar-user-menu-button'));
    expect(screen.getByRole('menu')).toHaveClass(panels.menu);
    member.unmount();

    render(
      <StaffRoleShell user={{ id: 's', role: 'staff', name: 'S' }} adminAccess={false}>
        Work
      </StaffRoleShell>
    );
    await user.click(within(screen.getByRole('banner')).getByTestId('sidebar-user-menu-button'));
    expect(screen.getByRole('menu')).toHaveClass(panels.menu);
  });

  it('names the home link in the header and uses the short catalogue labels in the dock', () => {
    mountMember();
    const home = within(screen.getByRole('banner')).getByRole('link', { name: 'Interdomestik' });
    expect(home).toHaveAttribute('href', '/member');
    const dock = within(screen.getByTestId('role-shell-bottom-nav'));
    expect(dock.getAllByRole('link').map(link => link.textContent)).toEqual([
      'home',
      'cases',
      'help',
      'documents',
    ]);
  });

  it.each([
    ['/member/claims', ['status', 'search', 'page']],
    ['/member/claims/claim-1', []],
    ['/member/claims/claim-1/upload', ['request', 'step']],
    ['/member/claims/claim-1/upload/received/doc-1', ['request']],
    ['/member/membership', ['selected']],
  ] as const)('keeps the state of %s for a language change', async (pathname, keys) => {
    state.pathname = pathname;
    mountMember();
    if (pathname.includes('/upload')) {
      const dock = within(screen.getByTestId('role-shell-bottom-nav'));
      expect(dock.getByRole('link', { name: 'documents' })).toHaveAttribute('aria-current', 'page');
      expect(dock.getByRole('link', { name: 'cases' })).not.toHaveAttribute('aria-current');
    }
    await userEvent.setup().click(screen.getByRole('button', { name: 'more' }));
    expect(useLocaleSwitch).toHaveBeenCalledWith(keys);
  });

  it.each([
    ['sq', 'mk', 'МК · Македонски'],
    ['mk', 'sq', 'SQ · Shqip'],
  ])('preserves the upload next step on a switch from %s to %s', async (from, to, label) => {
    state.locale = from;
    state.pathname = '/member/claims/claim-1/upload';
    state.query = '?request=request-1&step=next';
    useLocaleSwitch.mockImplementation((keys: readonly string[]) => (locale: string) => {
      state.replace(localeSwitchHref(state.pathname, state.query, keys), { locale });
    });
    mountMember();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'more' }));
    await user.click(screen.getByRole('button', { name: label }));
    expect(state.replace).toHaveBeenCalledExactlyOnceWith(
      '/member/claims/claim-1/upload?request=request-1&step=next',
      { locale: to }
    );
  });

  it('switches between Albanian and Macedonian and marks the current language', async () => {
    const user = userEvent.setup();
    state.pathname = '/member/diaspora';
    mountMember();
    expect(screen.queryByRole('group', { name: 'language' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'more' }));
    expect(useLocaleSwitch).toHaveBeenCalledWith(['country', 'origin', 'destination', 'transit']);
    const group = within(screen.getByRole('group', { name: 'language' }));
    const albanian = group.getByRole('button', { name: 'SQ · Shqip' });
    const macedonian = group.getByRole('button', { name: 'МК · Македонски' });
    expect(albanian).toHaveAttribute('aria-pressed', 'true');
    expect(macedonian).toHaveAttribute('aria-pressed', 'false');
    await user.click(albanian);
    expect(switchLocale).not.toHaveBeenCalled();
    await user.click(macedonian);
    await waitFor(() => expect(switchLocale).toHaveBeenCalledExactlyOnceWith('mk'));
  });
});

describe('SidebarBrand', () => {
  it('keeps the name of its link when the sidebar is collapsed', () => {
    render(
      <SidebarProvider defaultOpen={false}>
        <SidebarBrand role="agent" />
      </SidebarProvider>
    );
    const link = screen.getByRole('link', { name: /Interdomestik/ });
    const text = screen.getByText('Interdomestik').parentElement;
    expect(link).toContainElement(text);
    // `hidden` would take the text out of the accessible name; jsdom does not load the CSS.
    expect(text).toHaveClass('group-data-[state=collapsed]:sr-only');
    expect(text).not.toHaveClass('group-data-[state=collapsed]:hidden');
  });
});
