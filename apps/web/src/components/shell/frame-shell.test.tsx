import { state } from './role-shell.mocks.setup';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FolderOpen } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameEntry, FrameMenu } from './frame-menu';
import { rememberOpenSheet } from './frame-sheet-language';
import { FrameShell } from './frame-shell';
import { MemberRoleShell } from './member-role-shell';

const entry = (href: string, title = href): FrameEntry => ({ href, title, icon: FolderOpen });
const office: FrameMenu = {
  audience: 'admin',
  density: 'work',
  name: 'Admin',
  homeHref: '/admin',
  main: [entry('/admin'), entry('/admin/claims')],
  more: [
    { label: 'Operations', entries: [entry('/admin/branches', 'Branches')] },
    { label: 'Administration', entries: [entry('/admin/settings', 'Settings')] },
  ],
  settingsHref: '/admin/settings',
};
const mount = () =>
  render(
    <FrameShell menu={office} user={{ id: 'a', role: 'admin', name: 'A' }} context="Admin">
      Page
    </FrameShell>
  );

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  state.pathname = '/admin/branches';
  state.mobile = false;
});
afterEach(() => {
  state.mobile = true;
});

describe('the one frame, fed by a menu', () => {
  it('names the audience and holds under More what the row lacks, grouped and marked', async () => {
    const action = userEvent.setup();
    const { container } = mount();
    expect(
      within(screen.getByRole('banner')).getByText('Admin', { selector: 'span' })
    ).toBeTruthy();
    expect(container.querySelector('main')).toHaveAttribute('data-density', 'work');
    const row = within(screen.getByTestId('admin-top-navigation'));
    const more = row.getByRole('button', { name: 'more' });
    expect(more).toHaveAttribute('aria-current', 'page');
    await action.click(more);
    expect(screen.getByRole('menu')).toHaveAttribute('data-wp18-theme', 'admin');
    expect(screen.getByText('Operations')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Branches' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('has no More on the member’s computer: the row and the account menu hold everything', () => {
    state.pathname = '/member';
    render(<MemberRoleShell user={{ id: 'm', role: 'member', name: 'M' }}>Page</MemberRoleShell>);
    const row = within(screen.getByTestId('member-top-navigation'));
    expect(row.queryByRole('button', { name: 'more' })).toBeNull();
  });

  it('opens the sheet again after a language change, on the chosen language', async () => {
    state.mobile = true;
    state.pathname = '/member';
    const marker = document.body.appendChild(document.createElement('div'));
    marker.setAttribute('data-frame-sheet', '');
    rememberOpenSheet('sq');
    marker.remove();
    const action = userEvent.setup();
    render(<MemberRoleShell user={{ id: 'm', role: 'member', name: 'M' }}>Page</MemberRoleShell>);
    const sheet = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(sheet.getByRole('button', { name: 'SQ · Shqip' })).toHaveFocus());
    await action.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'more' })).toHaveFocus());
  });

  it('does not ask for a sheet when the language changes outside one', () => {
    rememberOpenSheet('mk');
    expect(window.sessionStorage).toHaveLength(0);
  });
});
