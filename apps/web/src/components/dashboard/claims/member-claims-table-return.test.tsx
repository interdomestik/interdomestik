import { QueryProvider } from '@/components/providers/query-provider';
import { AccountTabGuard } from '@/components/shell/account-tab-guard';
import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import {
  FIXTURE_MEMBER_VIEWER as viewer,
  wireResponse,
  wireRow,
} from '@/test/fixtures/claims-list-wire';
import { useQueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemberClaimsTable } from './member-claims-table';
import { catalogues, navigation } from './member-claims-table-test-support';

vi.unmock('next-intl');
const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('next/navigation', async () => (await loadMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());

function answer(requestId: string) {
  return {
    ...wireResponse([wireRow({ waitingForMember: true })]),
    nextRequest: {
      claimId: 'claim-1',
      requestId,
      requestedInformation: `Document ${requestId}`,
      dueAt: '2096-12-29T00:00:00.000Z',
    },
  };
}
const json = (body: unknown) => Response.json(body);
const fetcher = vi.fn<typeof fetch>();
const button = () => screen.getByTestId('member-case-filter-your-turn');
const next = () => screen.queryByTestId('member-cases-next-request-upload');

function mount(guard = false) {
  return render(tree(guard));
}

function RefreshList() {
  const client = useQueryClient();
  return (
    <button
      type="button"
      onClick={() => void client.invalidateQueries({ queryKey: ['claims', 'member'] })}
    >
      Refresh list
    </button>
  );
}

function tree(guard = false) {
  const table = <MemberClaimsTable viewer={viewer} phases={{}} newCaseAction="New case" />;
  return (
    <QueryProvider>
      <NextIntlClientProvider locale="en" messages={catalogues.en} timeZone="UTC">
        <RefreshList />
        {guard ? (
          <AccountTabGuard viewer={viewer} landing="/en">
            {table}
          </AccountTabGuard>
        ) : (
          table
        )}
      </NextIntlClientProvider>
    </QueryProvider>
  );
}

async function expectAnswer(requestId: string) {
  expect(
    await screen.findByTestId('member-cases-next-request-upload', {}, { timeout: 2500 })
  ).toHaveAttribute('href', `/member/claims/claim-1/upload?request=${requestId}`);
  expect(button().querySelector('strong')).toHaveTextContent('1');
}

beforeEach(() => {
  fetcher.mockReset();
  navigation.query = '';
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('replaces the answered request on the same case after automatic retry', async () => {
  fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
  fetcher.mockImplementation(() => Promise.resolve(json(answer('B'))));
  mount();
  expect(next()).toBeNull();
  expect(button().querySelector('strong')).toBeNull();
  await expectAnswer('B');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Document A')).not.toBeInTheDocument();
});

it('conceals the cached request after a background failure and shows the next request after retry', async () => {
  fetcher.mockResolvedValueOnce(json(answer('A')));
  fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
  fetcher.mockImplementation(() => Promise.resolve(json(answer('B'))));
  mount();
  await expectAnswer('A');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh list' }));
  await waitFor(() => expect(next()).toBeNull());
  expect(button().querySelector('strong')).toBeNull();
  expect(screen.queryByText('Flight Delay')).not.toBeInTheDocument();
  await expectAnswer('B');
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it.each([
  ['focus', true],
  ['focus', false],
  ['visibilitychange', false],
] as const)('refreshes on %s (empty: %s)', async (event, empty) => {
  fetcher.mockResolvedValueOnce(json(empty ? wireResponse([]) : answer('A')));
  fetcher.mockImplementation(() => Promise.resolve(json(answer('B'))));
  mount();
  if (empty) {
    await screen.findByTestId('member-claims-empty');
    expect(button().querySelector('strong')).toHaveTextContent('0');
    expect(next()).toBeNull();
  } else {
    await expectAnswer('A');
  }
  if (event === 'visibilitychange') {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(fetcher).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event(event));
  } else {
    fireEvent(window, new Event(event));
  }
  await expectAnswer('B');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it.each([false, true])('aborts a running fetch on return (cached: %s)', async cached => {
  let finish!: (value: Response) => void;
  const running = new Promise<Response>(resolve => {
    finish = resolve;
  });
  if (cached) fetcher.mockResolvedValueOnce(json(answer('A')));
  fetcher.mockReturnValueOnce(running);
  fetcher.mockImplementation(() => Promise.resolve(json(answer('B'))));
  mount();
  if (cached) {
    await expectAnswer('A');
    fireEvent.focus(window);
  }
  const count = cached ? 2 : 1;
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(count));
  await act(() => Promise.resolve());
  const signal = fetcher.mock.calls[count - 1][1]?.signal;
  act(() => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  if (!cached) expect(screen.getByText(catalogues.en.common.loading)).toBeVisible();
  await expectAnswer('B');
  await act(() => Promise.resolve(finish(json(answer('A')))));
  await expectAnswer('B');
  expect(fetcher).toHaveBeenCalledTimes(count + 1);
});

it('conceals the list synchronously on a foreign marker and restores it only after a new answer', async () => {
  localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
  fetcher.mockResolvedValueOnce(json(answer('A')));
  fetcher.mockImplementation(() => Promise.resolve(new Response(null, { status: 503 })));
  mount(true);
  await expectAnswer('A');
  localStorage.setItem(ACCOUNT_TAB_MARKER, '000000000000000000000002');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNT_TAB_MARKER }));
    expect(next()).toBeNull();
    expect(button().querySelector('strong')).toBeNull();
    expect(screen.queryByText('Flight Delay')).not.toBeInTheDocument();
  });
  expect(await screen.findByRole('alert', {}, { timeout: 11000 })).toBeVisible();
  expect(screen.getByRole('button', { name: catalogues.en.common.tryAgain })).toBeVisible();
  expect(next()).toBeNull();
  expect(button().querySelector('strong')).toBeNull();
  fetcher.mockImplementation(url =>
    Promise.resolve(
      url === '/account-tab'
        ? new Response(`<span data-viewer="${viewer}"></span>`, {
            headers: { 'content-type': 'text/html' },
          })
        : json(answer('B'))
    )
  );
  fireEvent(window, new StorageEvent('storage', { key: null }));
  await expectAnswer('B');
  expect(localStorage.getItem(ACCOUNT_TAB_MARKER)).toBe(viewer);
}, 15000);

it('conceals the settled answer when the key changes and until retry succeeds', async () => {
  let finish!: (value: Response) => void;
  fetcher.mockResolvedValueOnce(json(answer('A')));
  const view = mount();
  await expectAnswer('A');
  fetcher.mockReturnValueOnce(
    new Promise<Response>(resolve => {
      finish = resolve;
    })
  );
  fetcher.mockImplementation(() => Promise.resolve(new Response(null, { status: 503 })));
  navigation.query = 'page=3';
  view.rerender(tree());
  expect(next()).toBeNull();
  expect(button().querySelector('strong')).toBeNull();
  expect(screen.queryByText('Flight Delay')).not.toBeInTheDocument();
  await act(() => Promise.resolve(finish(new Response(null, { status: 503 }))));
  await screen.findByRole('alert', {}, { timeout: 11000 });
  expect(next()).toBeNull();
  expect(button().querySelector('strong')).toBeNull();
  fetcher.mockImplementation(() =>
    Promise.resolve(
      json({
        ...answer('B'),
        page: 3,
        totalPages: 1,
        claims: [],
      })
    )
  );
  fireEvent.click(screen.getByRole('button', { name: catalogues.en.common.tryAgain }));
  await expectAnswer('B');
  expect(screen.getByTestId('member-claims-empty')).toBeVisible();
}, 15000);
