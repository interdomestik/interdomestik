import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { signOutAndRedirectToLogin } from '@/lib/auth/logout';
import { act, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  answer,
  deferred,
  dispatch,
  expectAnswer,
  expectClear,
  guard,
  guardAnswer,
  guardViewer,
  list,
  mount,
  signal,
  storage,
} from './member-claims-moments.test-support';

vi.unmock('next-intl');
const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('next/navigation', async () => (await loadMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());

it.each([false, true])(
  'clears and aborts before same-tab logout returns (storage blocked: %s)',
  async blocked => {
    if (blocked) {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
    }
    list.mockResolvedValueOnce(answer('A'));
    mount();
    await expectAnswer('A');
    const replace = vi.fn(expectClear);
    await act(() =>
      signOutAndRedirectToLogin({
        locale: 'en',
        signOut: () => Promise.resolve(),
        replaceLocation: replace,
      })
    );
    expect(replace).toHaveBeenCalledWith('/en/login');
    expectClear();
    expect(list).toHaveBeenCalledTimes(1);
  }
);

it('aborts a pending answer during logout even before navigation commits', async () => {
  const late = deferred();
  list.mockReturnValue(late.pending);
  mount();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  const running = signal();
  await act(() =>
    signOutAndRedirectToLogin({
      locale: 'en',
      signOut: () => Promise.resolve(),
      replaceLocation: () => undefined,
    })
  );
  expect(running?.aborted).toBe(true);
  await late.finish(answer('A'));
  expectClear();
  expect(list).toHaveBeenCalledOnce();
});

it('accepts a valid list whose viewer digest differs from the guard marker', async () => {
  list.mockResolvedValueOnce(answer('A'));
  mount();
  await expectAnswer('A');
  expect(localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(guardViewer);
});

it.each(['out:synthetic', '000000000000000000000003'])(
  'recovers when the guard repairs %s after the list answers',
  async marker => {
    const check = deferred();
    guard.mockReturnValueOnce(check.pending);
    list.mockResolvedValueOnce(answer('A')).mockResolvedValueOnce(answer('B'));
    mount();
    await expectAnswer('A');
    localStorage.setItem(ACCOUNT_TAB_MARKER, marker);
    dispatch(window, storage());
    await expectAnswer('B');
    await check.finish(guardAnswer());
    await expectAnswer('B');
    expect(localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(guardViewer);
    expect(list).toHaveBeenCalledTimes(2);
  }
);

it('drops pending answers if the marker changes before its event, including a repair', async () => {
  const first = deferred();
  const second = deferred();
  list
    .mockReturnValueOnce(first.pending)
    .mockReturnValueOnce(second.pending)
    .mockResolvedValueOnce(answer('C'));
  mount();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  localStorage.setItem(ACCOUNT_TAB_MARKER, 'out:synthetic');
  await first.finish(answer('A'));
  expectClear();
  expect(list).toHaveBeenCalledTimes(2);
  localStorage.setItem(ACCOUNT_TAB_MARKER, guardViewer);
  await second.finish(answer('B'));
  await expectAnswer('C');
  expect(list).toHaveBeenCalledTimes(3);
});
