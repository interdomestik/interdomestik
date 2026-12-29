import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { wireResponse, wireRow } from '@/test/fixtures/claims-list-wire';
import claims from '@/messages/en/claims.json';
import common from '@/messages/en/common.json';
import {
  deferFetch,
  mockFetch,
  navigation,
  setupApiTable,
} from './member-claims-table-test-support';
import { SEARCH_COMMIT_DELAY_MS } from '@/hooks/use-responsive-search';

vi.unmock('next-intl');
const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('next/navigation', async () => (await loadMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());
vi.mock('./claim-status-badge', async () => (await loadMocks()).claimStatusBadgeMock());

const renderTable = await setupApiTable();
const waitForRequest = (count: number) => waitFor(() => expect(fetch).toHaveBeenCalledTimes(count));
describe('MemberClaimsTable (wire-to-mounted regression)', () => {
  it('conceals the previous answer and keeps paging controls until the requested page returns', async () => {
    mockFetch({ ...wireResponse([wireRow()]), totalPages: 2 });
    const { commit } = renderTable();
    const firstRow = await screen.findByRole('link', { name: 'Flight Delay' });
    const live = screen.getByText('Page 1 of 2: 1 case');
    const next = screen.getByTestId('member-claims-page-next');
    next.focus();
    fireEvent.click(next);

    expect(screen.getByTestId('member-claims-page-previous').tagName).toBe('SPAN');
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('href', '/member/claims?page=2');
    const pending = screen.getByTestId('member-claims-pagination-pending');
    expect(screen.getAllByRole('status')).toContain(pending);
    expect(firstRow).not.toBeInTheDocument();
    expect(pending).toBeInstanceOf(HTMLOutputElement);
    expect(pending).not.toHaveAttribute('aria-live');

    const finish = deferFetch();
    commit('page=2');
    expect(screen.getByText(common.common.loading)).toBeVisible();
    expect(firstRow).not.toBeInTheDocument();
    const region = screen.getByRole('region', { name: claims.claims.title });
    expect(region).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('member-claims-table-region')).toBeNull();
    // Paging controls remain stable while the new page loads.
    expect(within(region).queryByText('Page 1 of 2')).toBeNull();
    expect(within(region).queryByText('Page 2 of 2')).toBeNull();
    expect(region).not.toContainElement(live);
    expect(live).toBeEmptyDOMElement();
    expect(screen.getByTestId('member-claims-page-next')).toBe(next);
    expect(fireEvent.click(next)).toBe(false);
    await userEvent.keyboard('{Enter}');
    expect(next).toHaveFocus();
    expect(navigation.push).toHaveBeenCalledOnce();

    finish(
      new Response(
        JSON.stringify({
          ...wireResponse([wireRow({ id: 'page-two', title: 'Case on page two' })]),
          page: 2,
          totalPages: 2,
        })
      )
    );
    expect(await screen.findByRole('link', { name: 'Case on page two' })).toBeVisible();
    expect(screen.getByTestId('member-claims-table-region')).toBe(region);
    expect(screen.getByText('Page 2 of 2: 1 case')).toBe(live);
    expect(screen.getByTestId('member-claims-page-next').tagName).toBe('SPAN');
    expect(region).toHaveAttribute('aria-busy', 'false');
    expect(region).toHaveFocus();
    expect(screen.queryByTestId('member-claims-pagination-pending')).not.toBeInTheDocument();
  });

  it('keeps a filter navigation pending before URL commit and only shows current-key empty', async () => {
    mockFetch({ ...wireResponse([wireRow()]), totalPages: 2 });
    const { commit } = renderTable('en', true);
    await screen.findByRole('link', { name: 'Flight Delay' });
    fireEvent.click(screen.getByRole('button', { name: common.common.filter }));
    const draft = screen.getByTestId('member-claims-status-filter-draft');
    draft.focus();
    fireEvent.click(draft);
    const region = screen.getByRole('region', { name: claims.claims.title });
    expect(region).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('link', { name: 'Flight Delay' })).toBeNull();

    const finish = deferFetch();
    commit('status=draft');
    expect(screen.getByText(common.common.loading)).toBeVisible();
    expect(screen.queryByTestId('member-claims-empty')).not.toBeInTheDocument();
    finish(new Response(JSON.stringify({ ...wireResponse([]), totalPages: 0 })));

    const empty = await screen.findByTestId('member-claims-empty');
    expect(empty).toHaveTextContent(claims.claims.empty.filtered);
    expect(within(empty).queryByRole('link')).not.toBeInTheDocument();
    expect(draft).toHaveFocus();
  });

  it('conceals the first successful rows when an already-pending search commits', async () => {
    const firstPage = wireResponse([wireRow()]);
    mockFetch(firstPage);
    const finishFirstPage = deferFetch();
    const { commit } = renderTable('en', true);
    const region = screen.getByRole('region', { name: claims.claims.title });
    expect(within(region).getByText(common.common.loading)).toBeVisible();
    await waitForRequest(1);
    const finishSearch = deferFetch();

    vi.useFakeTimers();
    try {
      fireEvent.change(screen.getByRole('textbox', { name: common.common.search }), {
        target: { value: 'flight' },
      });
      act(() => vi.advanceTimersByTime(SEARCH_COMMIT_DELAY_MS));
      expect(navigation.push).toHaveBeenCalledWith('/member/claims?search=flight', {
        scroll: false,
      });
      expect(screen.getByTestId('member-claims-pending')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }

    await act(() => Promise.resolve(finishFirstPage(new Response(JSON.stringify(firstPage)))));
    expect(screen.queryByRole('link', { name: 'Flight Delay' })).toBeNull();
    const live = region.parentElement?.querySelector('[aria-live="polite"]');
    expect(live).toBeEmptyDOMElement();

    commit('search=flight');
    expect(screen.queryByRole('link', { name: 'Flight Delay' })).toBeNull();
    expect(within(region).getByText(common.common.loading)).toBeVisible();
    expect(live).toBeEmptyDOMElement();

    finishSearch(new Response(JSON.stringify(wireResponse([wireRow({ title: 'Search result' })]))));
    expect(await screen.findByRole('link', { name: 'Search result' })).toBeVisible();
    expect(live).toHaveTextContent('Page 1 of 1: 1 case');
  });

  it('discards a late answer for the previous address at page commit', async () => {
    mockFetch({ ...wireResponse([wireRow()]), totalPages: 2 });
    const { commit } = renderTable();
    const firstRow = await screen.findByRole('link', { name: 'Flight Delay' });
    const finishPrevious = deferFetch();
    fireEvent.focus(window);
    await waitForRequest(2);
    const finishPageTwo = deferFetch();
    commit('page=2');

    await act(() =>
      Promise.resolve(
        finishPrevious(
          new Response(JSON.stringify(wireResponse([wireRow({ title: 'Late old case' })])))
        )
      )
    );
    expect(screen.queryByRole('link', { name: 'Late old case' })).toBeNull();

    const region = screen.getByRole('region', { name: claims.claims.title });
    expect(firstRow).not.toBeInTheDocument();
    expect(within(region).getByText(common.common.loading)).toBeVisible();

    finishPageTwo(
      new Response(
        JSON.stringify({
          ...wireResponse([wireRow({ id: 'page-two', title: 'Case on page two' })]),
          page: 2,
          totalPages: 2,
        })
      )
    );
    expect(await screen.findByRole('link', { name: 'Case on page two' })).toBeVisible();
  });

  it('releases pagination immediately on Back after a page commits while loading', async () => {
    const firstPage = { ...wireResponse([wireRow()]), totalPages: 2 };
    mockFetch(firstPage);
    const { commit } = renderTable();
    await screen.findByRole('link', { name: 'Flight Delay' });

    const finishPageTwo = deferFetch();
    fireEvent.click(screen.getByTestId('member-claims-page-next'));
    commit('page=2');
    expect(screen.getByText(common.common.loading)).toBeVisible();
    expect(screen.getByTestId('member-claims-pagination-pending')).toBeVisible();

    await waitForRequest(2);
    commit('');
    expect(screen.queryByRole('link', { name: 'Flight Delay' })).toBeNull();
    expect(await screen.findByRole('link', { name: 'Flight Delay' })).toBeVisible();
    expect(screen.queryByTestId('member-claims-pagination-pending')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: claims.claims.title })).not.toHaveAttribute(
      'aria-busy',
      'true'
    );
    expect(screen.getByRole('link', { name: common.common.next })).not.toHaveAttribute(
      'aria-disabled'
    );
    finishPageTwo(new Response(JSON.stringify({ ...firstPage, page: 2 })));
  });
});
