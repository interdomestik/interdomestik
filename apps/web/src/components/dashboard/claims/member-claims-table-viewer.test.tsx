import {
  FIXTURE_MEMBER_VIEWER as viewerA,
  wireResponse,
  wireRow,
} from '@/test/fixtures/claims-list-wire';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  deferFetch,
  mockFetch,
  navigation,
  setupApiTable,
} from './member-claims-table-test-support';

vi.unmock('next-intl');
const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('next/navigation', async () => (await loadMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());

const renderTable = await setupApiTable();
const viewerB = '000000000000000000000002';
const aCases = wireResponse([
  wireRow({ id: 'a-1', title: 'Member A first case' }),
  wireRow({ id: 'a-2', title: 'Member A second case' }),
]);
const bCases = wireResponse([wireRow({ id: 'b-1', title: 'Member B case' })], viewerB);
const aCompletion = 'Page 1 of 1: 2 cases';
const bCompletion = 'Page 1 of 1: 1 case';

function response(body: unknown) {
  return new Response(JSON.stringify(body));
}

function expectNoMemberA() {
  expect(screen.queryByRole('link', { name: /Member A/ })).not.toBeInTheDocument();
  expect(screen.queryByText(aCompletion)).not.toBeInTheDocument();
}

describe('member claims viewer isolation', () => {
  it('keeps A and B separate through B filtering, Back, and a return to A with fresh reads', async () => {
    mockFetch(aCases);
    const { commit } = renderTable('en', 'compact', 30_000);
    expect(await screen.findByText(aCompletion)).toBeVisible();

    const finishB = deferFetch();
    commit('', viewerB);
    expectNoMemberA();
    expect(
      screen.queryByText('Showing the previous results while updating…')
    ).not.toBeInTheDocument();
    await act(() => Promise.resolve(finishB(response(bCases))));
    expect(await screen.findByRole('link', { name: 'Member B case' })).toBeVisible();
    expect(screen.getByText(bCompletion)).toBeVisible();

    const finishFilter = deferFetch();
    fireEvent.click(screen.getByTestId('member-case-filter-your-turn'));
    expect(navigation.push).toHaveBeenCalledWith('/member/claims?status=your-turn', {
      scroll: false,
    });
    commit('status=your-turn');
    expectNoMemberA();
    expect(screen.queryByRole('link', { name: 'Member B case' })).not.toBeInTheDocument();
    await act(() => Promise.resolve(finishFilter(response(wireResponse([], viewerB)))));
    await screen.findByTestId('member-claims-empty');
    expectNoMemberA();

    // Back commits the previous URL while the provider remains mounted.
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(response(bCases)));
    commit('');
    expect(screen.queryByRole('link', { name: 'Member B case' })).toBeNull();
    expect(await screen.findByRole('link', { name: 'Member B case' })).toBeVisible();
    expectNoMemberA();
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(response(aCases)));
    commit('', viewerA);
    expect(screen.queryByRole('link', { name: 'Member A first case' })).toBeNull();
    expect(await screen.findByRole('link', { name: 'Member A first case' })).toBeVisible();
    expect(screen.getByText(aCompletion)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Member B case' })).not.toBeInTheDocument();
    expect(screen.queryByText(bCompletion)).not.toBeInTheDocument();
    await screen.findByText(aCompletion);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it.each([
    ['A', aCases],
    ['B', bCases],
  ])(
    'discards a late %s response to the old request after switching to B',
    async (_label, body) => {
      mockFetch(bCases);
      const finishA = deferFetch();
      const replace = vi.fn();
      vi.stubGlobal('location', { replace });
      const { commit, queryClient } = renderTable('en', false, 30_000);
      await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      const signalA = vi.mocked(fetch).mock.calls[0]?.[1]?.signal;

      commit('', viewerB);
      expect(await screen.findByRole('link', { name: 'Member B case' })).toBeVisible();
      expect(signalA?.aborted).toBe(true);

      await act(() => Promise.resolve(finishA(response(body))));
      expectNoMemberA();
      expect(screen.getByText(bCompletion)).toBeVisible();
      expect(queryClient.getQueryData(['claims', 'member', viewerA, { page: 1 }])).toBeUndefined();
      expect(replace).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['B rows', bCases],
    ['B empty page', wireResponse([], viewerB)],
    ['rows without a viewer', { ...bCases, viewer: undefined }],
    ['empty page without a viewer', { ...wireResponse([]), viewer: undefined }],
  ])(
    'refuses %s under A, keeps foreign cached rows out of the document, and replaces the address',
    async (_label, body) => {
      const replace = vi.fn();
      vi.stubGlobal('location', { replace });
      mockFetch(aCases);
      const { commit, queryClient } = renderTable('en', false, 30_000);
      await screen.findByText(aCompletion);
      const otherViewerKey = ['claims', 'member', viewerB, { page: 1 }];
      const otherScopeKey = ['claims', 'staff_queue'];
      // An old cache entry cannot participate in this screen's answer.
      queryClient.setQueryData(otherViewerKey, bCases);
      queryClient.setQueryData(otherScopeKey, []);
      const finish = deferFetch();
      const settled = vi.fn();
      const unsubscribe = queryClient.getQueryCache().subscribe(event => {
        if (event.type === 'updated' && event.action.type === 'success')
          settled(event.query.queryKey);
      });

      commit('status=office&search=private+name');
      expectNoMemberA();
      await act(() => Promise.resolve(finish(response(body))));

      expect(replace).toHaveBeenCalledExactlyOnceWith('/en/member');
      expectNoMemberA();
      expect(screen.queryByRole('link', { name: 'Member B case' })).not.toBeInTheDocument();
      expect(screen.queryByTestId('member-claims-empty')).not.toBeInTheDocument();
      expect(settled).not.toHaveBeenCalled();
      expect(queryClient.getQueryData(otherViewerKey)).toBe(bCases);
      expect(queryClient.getQueryData(otherScopeKey)).toEqual([]);
      expect(fetch).toHaveBeenCalledTimes(2);
      unsubscribe();
    }
  );
});
