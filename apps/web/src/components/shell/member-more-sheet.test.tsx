import { state } from './role-shell.mocks.setup';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberRoleShell } from './member-role-shell';

const switchLocale = vi.hoisted(() => vi.fn());
const useLocaleSwitch = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-locale-switch', () => ({ useLocaleSwitch }));

async function openSheet(membership?: ComponentProps<typeof MemberRoleShell>['membership']) {
  const user = userEvent.setup();
  render(
    <MemberRoleShell
      user={{ id: 'member-1', role: 'member', name: 'Member One' }}
      membership={membership}
    >
      <h1>Member page</h1>
    </MemberRoleShell>
  );
  const more = screen.getByRole('button', { name: 'more' });
  await user.click(more);
  return { user, more, sheet: await screen.findByRole('dialog', { name: 'more' }) };
}
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

beforeEach(() => {
  state.pathname = '/member';
  state.query = '';
  vi.clearAllMocks();
  useLocaleSwitch.mockReturnValue(switchLocale);
});
afterEach(() => vi.unstubAllGlobals());

describe('the member More sheet', () => {
  it('names the person and offers what the dock lacks, the new case first', async () => {
    const { sheet } = await openSheet();
    expect(within(sheet).getByRole('button', { name: 'Member One' })).toBeInTheDocument();
    const menu = within(sheet).getByRole('navigation', { name: 'menu' });
    expect(
      within(menu)
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
    ).toEqual(['/member/claims/new', '/member/membership', '/member/settings']);
  });

  it('marks the current destination', async () => {
    state.pathname = '/member/membership/card';
    const { sheet } = await openSheet();
    const current = within(sheet)
      .getAllByRole('link')
      .filter(link => link.getAttribute('aria-current') === 'page');
    expect(current.map(link => link.getAttribute('href'))).toEqual(['/member/membership']);
  });

  it.each(['/member/claims/new', '/member/settings', '/member/help'])(
    'closes when %s opens here and stays for a new tab',
    async href => {
      const { sheet } = await openSheet();
      const link = within(sheet)
        .getAllByRole('link')
        .find(entry => entry.getAttribute('href') === href)!;
      fireEvent.click(link, { metaKey: true });
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.click(link);
      await closed();
    }
  );

  it('marks More, with its page in the sheet, while the page is one of its own', async () => {
    state.pathname = '/member/settings';
    const { more, sheet } = await openSheet();
    expect(more).toHaveAttribute('aria-current', 'page');
    const current = within(sheet)
      .getAllByRole('link')
      .filter(link => link.getAttribute('aria-current') === 'page');
    expect(current.map(link => link.getAttribute('href'))).toEqual(['/member/settings']);
  });

  it('does not mark More on a page of the dock', () => {
    render(<MemberRoleShell user={{ id: 'member-1', role: 'member' }}>Page</MemberRoleShell>);
    expect(screen.getByRole('button', { name: 'more' })).not.toHaveAttribute('aria-current');
  });

  it.each(['valid', 'attention', 'inactive'] as const)(
    'shows a membership that is %s as such',
    async tone => {
      const { sheet } = await openSheet(Promise.resolve(tone));
      const tile = within(sheet).getByRole('link', { name: /^membership/ });
      await waitFor(() => expect(tile).toHaveAttribute('data-tone', tone));
    }
  );

  it('takes the green away while the membership is read again', async () => {
    const shell = (membership: Promise<'valid'>) => (
      <MemberRoleShell user={{ id: 'member-1', role: 'member' }} membership={membership}>
        Page
      </MemberRoleShell>
    );
    const { rerender } = render(shell(Promise.resolve('valid')));
    await userEvent.setup().click(screen.getByRole('button', { name: 'more' }));
    const tile = await screen.findByRole('link', { name: /^membership/ });
    await waitFor(() => expect(tile).toHaveAttribute('data-tone', 'valid'));
    rerender(shell(new Promise(() => {})));
    expect(tile).toHaveAttribute('data-tone', 'inactive');
  });

  it('promises no membership before it is read or when that fails', async () => {
    const { sheet } = await openSheet(Promise.reject(new Error('no database')));
    await act(async () => {});
    expect(within(sheet).getByRole('link', { name: /^membership/ })).toHaveAttribute(
      'data-tone',
      'inactive'
    );
  });

  it('switches the language and signs out', async () => {
    state.pathname = '/member/diaspora';
    const { user, sheet } = await openSheet();
    expect(useLocaleSwitch.mock.calls.every(([keys]) => keys.includes('country'))).toBe(true);
    const languages = within(within(sheet).getByRole('group', { name: 'language' }));
    await user.click(languages.getByRole('button', { name: 'МК · Македонски' }));
    expect(switchLocale).toHaveBeenCalledExactlyOnceWith('mk');
    await user.click(within(sheet).getByRole('button', { name: 'logout' }));
    expect(state.logout).toHaveBeenCalledExactlyOnceWith({ locale: 'sq', signOut: state.signOut });
  });

  it('returns the focus to More after Escape and after its own close entry', async () => {
    const { user, more, sheet } = await openSheet();
    await user.keyboard('{Escape}');
    await closed();
    await waitFor(() => expect(more).toHaveFocus());
    await user.click(more);
    const dock = within(await screen.findByRole('dialog')).getByRole('navigation', {
      name: 'label',
    });
    await user.click(within(dock).getByRole('button', { name: 'close' }));
    await closed();
    await waitFor(() => expect(more).toHaveFocus());
    expect(sheet).not.toBeInTheDocument();
  });

  it('scrolls to what takes the focus, but not to the account menu outside it', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const { user, sheet } = await openSheet();
    const account = within(sheet).getByRole('button', { name: 'Member One' });
    scrolled.mockClear();
    account.blur();
    act(() => account.focus());
    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scrolled.mock.contexts.at(-1)).toBe(account);
    await user.keyboard('{Enter}');
    const entry = await screen.findByRole('menuitem', { name: 'logout' });
    scrolled.mockClear();
    act(() => entry.focus());
    expect(scrolled.mock.contexts).not.toContain(entry);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('does not stay open over the page that the back button brings', async () => {
    await openSheet();
    fireEvent.popState(window);
    await closed();
  });

  it('takes the phone back request itself where the browser offers it', async () => {
    const watchers: EventTarget[] = [];
    const destroy = vi.fn();
    class CloseWatcher extends EventTarget {
      destroy = destroy;
      constructor() {
        super();
        watchers.push(this);
      }
    }
    vi.stubGlobal('CloseWatcher', CloseWatcher);
    await openSheet();
    expect(watchers).toHaveLength(1);
    act(() => {
      watchers[0].dispatchEvent(new Event('close'));
    });
    await closed();
    expect(destroy).toHaveBeenCalledOnce();
  });
});
