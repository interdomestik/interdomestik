import { state } from './role-shell.mocks.setup';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberRoleShell } from './member-role-shell';

const save = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-save-preferred-locale', () => ({ useSavePreferredLocale: () => save }));

const mount = () =>
  render(
    <MemberRoleShell user={{ id: 'member-1', role: 'member', name: 'Member One' }}>
      <h1>Member page</h1>
    </MemberRoleShell>
  );
/** Chooses a language in the account menu of the open sheet, by keyboard as in the menu's own test. */
async function choose(name: RegExp) {
  const user = userEvent.setup();
  const { unmount } = mount();
  await user.click(screen.getByRole('button', { name: 'more' }));
  const sheet = await screen.findByRole('dialog', { name: 'more' });
  await user.click(within(sheet).getByRole('button', { name: 'Member One' }));
  await user.click(await screen.findByRole('menuitem', { name: /language/ }));
  (await screen.findByRole('menuitem', { name })).focus();
  await user.keyboard('{Enter}');
  return { user, unmount };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  state.pathname = '/member';
  state.locale = 'sq';
  save.mockResolvedValue('saved');
});
afterEach(() => {
  vi.restoreAllMocks();
  state.locale = 'sq';
});

describe('a language change from the open sheet', () => {
  it.each([
    [/Deutsch/, 'de', 'Member One'],
    [/English/, 'en', 'Member One'],
    [/Srpski/, 'sr', 'Member One'],
    [/Македонски/, 'mk', 'МК · Македонски'],
  ])('opens it again on %s with the focus inside', async (name, locale, focused) => {
    const { unmount } = await choose(name);
    await waitFor(() =>
      expect(state.replace).toHaveBeenCalledExactlyOnceWith('/member', { locale })
    );
    unmount();
    state.locale = locale;
    mount();
    const sheet = await screen.findByRole('dialog', { name: 'more' });
    await waitFor(() => expect(within(sheet).getByRole('button', { name: focused })).toHaveFocus());
  });

  it('does not open again after the current language was chosen', async () => {
    const { user, unmount } = await choose(/Shqip/);
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith('sq'));
    await act(async () => {});
    expect(window.sessionStorage).toHaveLength(0);
    await user.keyboard('{Escape}');
    unmount();
    mount();
    await act(async () => {});
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['Escape', (user: UserEvent) => user.keyboard('{Escape}')],
    ['the back button', async () => void fireEvent.popState(window)],
    ['a link', async () => void fireEvent.click(screen.getByRole('link', { name: /^settings/ }))],
  ])('does not open again when %s closed it before the new page came', async (_, close) => {
    const { user } = await choose(/Deutsch/);
    await waitFor(() => expect(state.replace).toHaveBeenCalledOnce());
    expect(window.sessionStorage).toHaveLength(1);
    await close(user);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.sessionStorage).toHaveLength(0);
  });

  it('still changes the language when the storage is full', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await choose(/Deutsch/);
    await waitFor(() =>
      expect(state.replace).toHaveBeenCalledExactlyOnceWith('/member', { locale: 'de' })
    );
  });

  it('shows the frame when the browser refuses its storage', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    mount();
    expect(screen.getByRole('heading', { name: 'Member page' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
