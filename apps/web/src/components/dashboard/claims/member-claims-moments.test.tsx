import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  answer,
  deferred,
  dispatch,
  expectAnswer,
  expectClear,
  guard,
  list,
  mount,
  signal,
  storage,
  unavailable,
} from './member-claims-moments.test-support';

vi.unmock('next-intl');
const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('next/navigation', async () => (await loadMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());

it.each([
  ['focus', () => window, () => new Event('focus')],
  ['visible', () => document, () => new Event('visibilitychange')],
  ['online', () => window, () => new Event('online')],
  ['offline', () => window, () => new Event('offline')],
  ['same-address popstate', () => window, () => new PopStateEvent('popstate')],
  [
    'persisted pageshow',
    () => window,
    () => new PageTransitionEvent('pageshow', { persisted: true }),
  ],
  ['marker', () => window, () => storage()],
  ['clear storage', () => window, () => storage(null)],
  ['sign-in message', () => window, () => storage('better-auth.message')],
] as const)(
  'conceals in the %s listener and starts a fresh request',
  async (_name, target, event) => {
    const next = deferred();
    list.mockResolvedValueOnce(answer('A')).mockReturnValue(next.pending);
    mount();
    await expectAnswer('A');
    dispatch(target(), event());
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    await next.finish(answer('B'));
    await expectAnswer('B');
  }
);

it('keeps hidden and blur unchanged and clears for pagehide before a persisted restore', async () => {
  list.mockResolvedValueOnce(answer('A')).mockImplementation(() => Promise.resolve(answer('B')));
  mount();
  await expectAnswer('A');
  vi.mocked(document, true);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  fireEvent.blur(window);
  await expectAnswer('A');
  expect(list).toHaveBeenCalledOnce();
  dispatch(window, new PageTransitionEvent('pagehide', { persisted: true }));
  expect(list).toHaveBeenCalledOnce();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  dispatch(window, new PageTransitionEvent('pageshow', { persisted: true }));
  await expectAnswer('B');
});

it('conceals on visible and again on a later focus', async () => {
  list
    .mockResolvedValueOnce(answer('A'))
    .mockResolvedValueOnce(answer('B'))
    .mockResolvedValueOnce(answer('C'));
  mount();
  await expectAnswer('A');
  dispatch(document, new Event('visibilitychange'));
  await expectAnswer('B');
  dispatch(window, new Event('focus'));
  expect(list).toHaveBeenCalledTimes(3);
  await expectAnswer('C');
});

it('retries a settled list after offline and asks again online', async () => {
  list.mockResolvedValueOnce(answer('A'));
  mount();
  await expectAnswer('A');
  dispatch(window, new Event('offline'));
  expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toBeVisible();
  expectClear();
  expect(list).toHaveBeenCalledTimes(4);
  list.mockResolvedValueOnce(answer('B'));
  dispatch(window, new Event('online'));
  await expectAnswer('B');
}, 6500);

it('returns from Activity with nothing earlier while the same viewer waits', async () => {
  const next = deferred();
  list.mockResolvedValueOnce(answer('A')).mockReturnValue(next.pending);
  const tab = mount();
  await expectAnswer('A');
  tab.mode('hidden');
  tab.mode('visible');
  expectClear();
  await next.finish(answer('B'));
  await expectAnswer('B');
});

it('clears Activity before reveal when the marker changes and both reads fail', async () => {
  list.mockResolvedValueOnce(answer('A'));
  const tab = mount();
  await expectAnswer('A');
  tab.mode('hidden');
  localStorage.setItem(ACCOUNT_TAB_MARKER, '000000000000000000000003');
  guard.mockImplementationOnce(() => Promise.resolve(unavailable()));
  tab.mode('visible');
  expectClear();
  const retry = await screen.findByRole('button', { name: 'Try again' });
  fireEvent.click(retry);
  expectClear();
  expect(await screen.findByRole('alert', {}, { timeout: 4500 })).toBeVisible();
  expectClear();
  list.mockResolvedValueOnce(answer('B'));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await expectAnswer('B');
}, 6500);

it('never reuses the All answer after Your turn refreshed', async () => {
  const next = deferred();
  list
    .mockResolvedValueOnce(answer('A'))
    .mockResolvedValueOnce(answer('A'))
    .mockResolvedValueOnce(answer('B'))
    .mockReturnValue(next.pending);
  const tab = mount();
  await expectAnswer('A');
  tab.commit('status=your-turn');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await expectAnswer('A');
  dispatch(window, new Event('focus'));
  await expectAnswer('B');
  tab.commit('');
  expectClear();
  await next.finish(answer('B'));
  await expectAnswer('B');
});

it('paints only the third answer after A to B to A', async () => {
  const first = deferred();
  const second = deferred();
  const third = deferred();
  list
    .mockReturnValueOnce(first.pending)
    .mockReturnValueOnce(second.pending)
    .mockReturnValue(third.pending);
  const tab = mount();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  const firstSignal = signal();
  tab.commit('status=your-turn');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  const secondSignal = signal();
  tab.commit('');
  expect(firstSignal?.aborted).toBe(true);
  expect(secondSignal?.aborted).toBe(true);
  expectClear();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  await third.finish(answer('C'));
  await expectAnswer('C');
  await first.finish(answer('A'));
  await second.finish(answer('B'));
  await expectAnswer('C');
});

it('keeps StrictMode loading when the first request aborts', async () => {
  const current = deferred();
  list
    .mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
        })
    )
    .mockReturnValue(current.pending);
  mount({ strict: true });
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  const first = signal();
  dispatch(window, new Event('focus'));
  expect(first?.aborted).toBe(true);
  expectClear();
  expect(screen.queryByRole('alert')).toBeNull();
  await current.finish(answer('B'));
  await expectAnswer('B');
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each(['My cases', 'Your turn'])(
  'clears on %s navigation before the server commits',
  async name => {
    const next = deferred();
    list.mockResolvedValueOnce(answer('A')).mockReturnValue(next.pending);
    const tab = mount();
    await expectAnswer('A');
    const target =
      name === 'My cases'
        ? screen.getByRole('link', { name })
        : screen.getByTestId('member-case-filter-your-turn');
    act(() => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expectClear();
    });
    expect(list).toHaveBeenCalledOnce();
    tab.commit(name === 'My cases' ? '' : 'status=your-turn', 'second');
    expectClear();
    await next.finish(answer('B'));
    await expectAnswer('B');
  }
);

it('clears a settled answer during failed restore until the guard retries and reveals', async () => {
  const next = deferred();
  list.mockResolvedValueOnce(answer('A')).mockReturnValue(next.pending);
  guard.mockResolvedValueOnce(unavailable());
  mount();
  await expectAnswer('A');
  dispatch(window, new PageTransitionEvent('pageshow', { persisted: true }));
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(list).toHaveBeenCalledOnce();
  fireEvent.click(retry);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expectClear();
  await next.finish(answer('B'));
  await expectAnswer('B');
});
