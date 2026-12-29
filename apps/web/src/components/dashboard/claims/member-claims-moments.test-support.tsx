import { QueryProvider } from '@/components/providers/query-provider';
import { AccountTabGuard } from '@/components/shell/account-tab-guard';
import { Link } from '@/i18n/routing';
import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { FIXTURE_MEMBER_VIEWER, wireResponse, wireRow } from '@/test/fixtures/claims-list-wire';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { Activity, StrictMode } from 'react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { MemberClaimsTable } from './member-claims-table';
import { catalogues, navigation } from './member-claims-table-test-support';

export const guardViewer = '000000000000000000000002';
export const unavailable = () => new Response(null, { status: 503 });
export const guardAnswer = () =>
  new Response(`<span data-viewer="${guardViewer}"></span>`, {
    headers: { 'content-type': 'text/html' },
  });

export function answer(requestId: string, title = `Case ${requestId}`) {
  return Response.json({
    ...wireResponse([wireRow({ title, waitingForMember: true })]),
    nextRequest: {
      claimId: 'claim-1',
      requestId,
      requestedInformation: `Document ${requestId}`,
      dueAt: '2096-12-29T00:00:00.000Z',
    },
  });
}

export const list = vi.fn<typeof fetch>();
export const guard = vi.fn<typeof fetch>();

beforeEach(() => {
  onlineManager.setOnline(true);
  navigation.query = '';
  navigation.push.mockClear();
  list.mockReset().mockImplementation(() => Promise.resolve(unavailable()));
  guard.mockReset().mockImplementation(() => Promise.resolve(guardAnswer()));
  vi.stubGlobal('fetch', (url: RequestInfo | URL, init?: RequestInit) =>
    (url === '/account-tab' ? guard : list)(url, init)
  );
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  localStorage.setItem(ACCOUNT_TAB_MARKER, guardViewer);
  window.history.replaceState({}, '', '/member/claims');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  delete document.documentElement.dataset.accountTabLeaving;
});

export function mount({ strict = false, guarded = true } = {}) {
  let mode: 'visible' | 'hidden' = 'visible';
  let renderId = 'first';
  function tree() {
    const props = {
      viewer: FIXTURE_MEMBER_VIEWER,
      renderId,
      phases: {},
      newCaseAction: 'New case',
    };
    const table = <MemberClaimsTable {...props} />;
    const content = (
      <QueryProvider>
        <NextIntlClientProvider locale="en" messages={catalogues.en} timeZone="UTC">
          <Link href="/member/claims" onClick={event => event.preventDefault()}>
            My cases
          </Link>
          <Activity mode={mode}>
            {guarded ? (
              <AccountTabGuard viewer={guardViewer} landing="/en">
                {table}
              </AccountTabGuard>
            ) : (
              table
            )}
          </Activity>
        </NextIntlClientProvider>
      </QueryProvider>
    );
    return strict ? <StrictMode>{content}</StrictMode> : content;
  }
  const view = render(tree());
  return {
    mode(next: typeof mode) {
      mode = next;
      view.rerender(tree());
    },
    commit(query: string, nextRenderId = renderId) {
      navigation.query = query;
      renderId = nextRenderId;
      view.rerender(tree());
    },
  };
}

export function deferred() {
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>(done => {
    resolve = done;
  });
  return {
    pending,
    finish: (response: Response) => act(() => Promise.resolve(resolve(response))),
  };
}

export function signal() {
  return list.mock.lastCall?.[1]?.signal;
}

export function expectClear() {
  expect(screen.queryByTestId('member-cases-next-request-upload')).toBeNull();
  expect(screen.getByTestId('member-case-filter-your-turn').querySelector('strong')).toBeNull();
  expect(screen.queryByText(/^Case [ABC]$/)).toBeNull();
}

export async function expectAnswer(id: string) {
  expect(await screen.findByTestId('member-cases-next-request-upload')).toHaveAttribute(
    'href',
    `/member/claims/claim-1/upload?request=${id}`
  );
  expect(
    screen.getByTestId('member-case-filter-your-turn').querySelector('strong')
  ).toHaveTextContent('1');
  expect(screen.getByRole('link', { name: `Case ${id}` })).toBeVisible();
}

export function dispatch(target: Window | Document, event: Event) {
  act(() => {
    target.dispatchEvent(event);
    expectClear();
  });
}

export function storage(key: string | null = ACCOUNT_TAB_MARKER): StorageEvent {
  return new StorageEvent('storage', { key });
}
