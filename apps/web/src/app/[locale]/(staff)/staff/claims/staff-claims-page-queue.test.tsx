import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageMocks as mocks, setPageCopy } from './staff-claims-page.test-mocks';

import agentClaimsCatalog from '@/messages/en/agent-claims.json';
import claimsTrackingCatalog from '@/messages/en/claims-tracking.json';

// Page-level wiring of the rebuilt queue: which empty state, which heading levels and which
// settled summary the page itself chooses (the component tests supply these as inputs).
const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: Readonly<{ children: ReactNode; href: string; prefetch?: boolean }>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push }),
}));
setPageCopy('en', { ...agentClaimsCatalog, ...claimsTrackingCatalog });

import StaffClaimsPage from './_core.entry';

const queueClaim: StaffClaimsListItem = {
  id: 'claim-1',
  claimNumber: null,
  companyName: null,
  title: 'Rast',
  status: 'verification',
  stageLabel: 'Verification',
  updatedAt: '2026-09-27T22:30:00.000Z',
  memberName: 'Anëtar',
  memberNumber: null,
  staffId: null,
  isDiasporaOrigin: false,
  diasporaCountry: null,
};

function sessionFor(role: 'staff' | 'branch_manager') {
  return { user: { id: 'user-1', role, tenantId: 'tenant-ks', branchId: 'branch-1' } };
}
async function renderPage(searchParams: Record<string, string> = {}) {
  render(
    await StaffClaimsPage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve(searchParams),
    })
  );
}

describe('StaffClaimsPage queue wiring', () => {
  beforeEach(() => {
    mocks.authorize.mockReset().mockResolvedValue(mintTestTenantAuthority('tenant-ks'));
    mocks.getSession.mockReset().mockResolvedValue(sessionFor('branch_manager'));
    mocks.getClaims.mockReset().mockResolvedValue([]);
    mocks.countClaims.mockReset().mockResolvedValue(0);
    mocks.getAttention.mockReset().mockResolvedValue({});
  });

  it('treats a search alone as filtered: filtered empty copy and a Clear filters link', async () => {
    await renderPage({ search: 'no matching claim' });

    const empty = within(screen.getByTestId('staff-claims-empty'));
    expect(empty.getByText('No claims match the current filters')).toBeVisible();
    expect(empty.getByRole('link', { name: 'Clear filters' })).toHaveAttribute(
      'href',
      '/en/staff/claims'
    );
  });

  it('shows the default empty copy without Clear filters when nothing is filtered', async () => {
    await renderPage();

    expect(screen.getByTestId('staff-claims-empty')).toHaveTextContent('No claims in queue');
    expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('groups the staff queue: group h2 and claim h3', async () => {
    mocks.getSession.mockResolvedValueOnce(sessionFor('staff'));
    mocks.getClaims.mockResolvedValueOnce([queueClaim]);
    await renderPage();

    const group = screen.getByRole('rowgroup', { name: 'Unassigned cases' });
    expect(within(group).getByRole('heading', { level: 2 })).toBe(
      screen.getByTestId('staff-claims-group-unassigned')
    );
    expect(within(group).getByRole('heading', { level: 3, name: 'Rast' })).toBeVisible();
  });

  it('keeps the branch-manager queue flat: claim h2 and no h3', async () => {
    mocks.getClaims.mockResolvedValueOnce([queueClaim]);
    await renderPage();

    const queue = within(screen.getByTestId('staff-claims-queue'));
    expect(queue.getAllByRole('heading', { level: 2 })).toEqual([
      queue.getByRole('heading', { level: 2, name: 'Rast' }),
    ]);
    expect(queue.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claims-page-filters')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claims-late-case')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claims-task-link')).not.toBeInTheDocument();
    expect(mocks.getAttention).not.toHaveBeenCalled();
  });

  it('shows the oldest office deadline and keeps the search and page in the filter address', async () => {
    mocks.getSession.mockResolvedValueOnce(sessionFor('staff'));
    mocks.countClaims.mockResolvedValueOnce(25);
    mocks.getClaims.mockResolvedValueOnce([
      { ...queueClaim, id: 'newer', staffId: 'user-1' },
      { ...queueClaim, id: 'oldest', staffId: 'user-1', claimNumber: 'CLM-KS-2026-000004' },
    ]);
    mocks.getAttention.mockResolvedValueOnce({
      newer: {
        nextActor: 'staff',
        overdueFollowUpDueAt: '2026-09-28T09:00:00.000Z',
        overdueFollowUpSource: 'case_register',
      },
      oldest: {
        nextActor: 'staff',
        overdueFollowUpDueAt: '2026-09-25T09:00:00.000Z',
        overdueFollowUpSource: 'case_register',
      },
    });
    await renderPage({ page: '2', search: 'Case', view: 'late' });

    const facet = screen.getByTestId('staff-claims-page-filter-late');
    expect(screen.getByTestId('staff-claims-page-filters').firstElementChild).toBe(facet);
    expect(facet).toHaveAttribute('aria-current', 'true');
    expect(facet).toHaveAttribute('href', '/staff/claims?search=Case&view=late&page=2');
    expect(facet.querySelector('b')).toHaveTextContent('2');
    const late = within(screen.getByTestId('staff-claims-late-case'));
    expect(late.getByRole('heading')).toHaveTextContent('Rast · 04');
    expect(late.getAllByRole('link')).toHaveLength(1);
    expect(screen.getAllByTestId('staff-claims-task-link')[0]).toHaveAttribute(
      'href',
      '/staff/claims/oldest#staff-claim-documents'
    );
    expect(mocks.getAttention).toHaveBeenCalledTimes(1);
  });

  it('omits the late office card when only the member deadline has passed', async () => {
    mocks.getSession.mockResolvedValueOnce(sessionFor('staff'));
    mocks.countClaims.mockResolvedValueOnce(1);
    mocks.getClaims.mockResolvedValueOnce([{ ...queueClaim, staffId: 'user-1' }]);
    mocks.getAttention.mockResolvedValueOnce({
      'claim-1': { nextActor: 'member', overdueFollowUpDueAt: '2026-09-28T09:00:00.000Z' },
    });
    await renderPage();
    expect(screen.queryByTestId('staff-claims-late-case')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claims-page-filter-late')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-claim-overdue-follow-up')).toBeInTheDocument();
    expect(screen.getByTestId('staff-claims-task-link')).toHaveAttribute(
      'href',
      '/staff/claims/claim-1#staff-claim-requests'
    );
  });

  it('propagates a failed staff list read without constructing the page counts', async () => {
    mocks.getSession.mockResolvedValueOnce(sessionFor('staff'));
    mocks.getClaims.mockRejectedValueOnce(new Error('queue read failed'));
    await expect(renderPage()).rejects.toThrow('queue read failed');
    expect(mocks.getAttention).not.toHaveBeenCalled();
  });

  it('names every active filter and the search in the settled status', async () => {
    await renderPage({
      assigned: 'unassigned',
      diaspora: 'diaspora',
      search: 'Acme',
      status: 'verification',
    });

    expect(screen.getByRole('status').textContent).toBe(
      '0 claims for “Acme” Filters: Unassigned, Verification and Diaspora / Green Card'
    );
  });

  describe('paging', () => {
    const lastCall = () => mocks.getClaims.mock.calls.at(-1)?.[0];

    it('shows the true total and the next link on the first of several pages', async () => {
      mocks.countClaims.mockResolvedValue(45);
      mocks.getClaims.mockResolvedValueOnce([queueClaim]);
      await renderPage({ status: 'verification' });

      expect(lastCall()).toMatchObject({ limit: 20, offset: 0 });
      expect(screen.getByTestId('staff-claims-results-count')).toHaveTextContent(/^45 claims/);
      expect(screen.getByTestId('staff-claims-page-status')).toHaveTextContent('Page 1 of 3');
      expect(screen.queryByTestId('staff-claims-page-previous')).not.toBeInTheDocument();
      expect(screen.getByTestId('staff-claims-page-next')).toHaveAttribute(
        'href',
        '/en/staff/claims?status=verification&page=2'
      );
    });

    it('reads the next rows for page 2 and links both ways', async () => {
      mocks.countClaims.mockResolvedValue(45);
      await renderPage({ page: '2' });

      expect(lastCall()).toMatchObject({ limit: 20, offset: 20 });
      expect(screen.getByTestId('staff-claims-page-previous')).toHaveAttribute(
        'href',
        '/en/staff/claims'
      );
      expect(screen.getByTestId('staff-claims-page-next')).toHaveAttribute(
        'href',
        '/en/staff/claims?page=3'
      );
    });

    it('counts and lists with the same filters and authority', async () => {
      mocks.countClaims.mockResolvedValue(45);
      await renderPage({ page: '2', search: 'Acme' });

      const listCall = lastCall();
      expect(listCall).toBeDefined();
      const listFilters = { ...listCall };
      delete listFilters.limit;
      delete listFilters.offset;
      expect(mocks.countClaims).toHaveBeenCalledExactlyOnceWith(listFilters);
    });

    it.each(['0', '-1', 'abc', '2.5', '1e3', '', '99999', ' 2'])(
      'falls back to page 1 for page=%j',
      async page => {
        mocks.countClaims.mockResolvedValue(45);
        await renderPage({ page });

        // 99999 is not digits-only within the bound and 2.5 / 1e3 are not integers.
        expect(lastCall()).toMatchObject({ offset: 0 });
        expect(screen.getByTestId('staff-claims-page-status')).toHaveTextContent('Page 1 of 3');
      }
    );

    it('fits a page past the end to the last page and hides next', async () => {
      mocks.countClaims.mockResolvedValue(45);
      await renderPage({ page: '9999' });

      expect(lastCall()).toMatchObject({ offset: 40 });
      expect(screen.getByTestId('staff-claims-page-status')).toHaveTextContent('Page 3 of 3');
      expect(screen.queryByTestId('staff-claims-page-next')).not.toBeInTheDocument();
    });

    // 1a n18: changing a filter or clearing the search starts again at page 1 of the new result.
    it('drops the page from every filter choice, clear-search link and search field on page 2', async () => {
      mocks.countClaims.mockResolvedValue(45);
      await renderPage({ page: '2', search: 'Acme', status: 'verification' });

      push.mockClear();
      for (const group of ['assignment', 'status', 'diaspora']) {
        const list = screen.getByTestId(`staff-claims-${group}-filters`);
        for (const option of within(list).getAllByRole('option')) {
          fireEvent.change(list, { target: { value: option.getAttribute('value') } });
        }
      }
      const searchForm = screen.getByTestId('staff-claims-search-form');
      const clearSearch = within(searchForm).getAllByRole('link');
      expect(push.mock.calls.length).toBeGreaterThan(3);
      expect(clearSearch).toHaveLength(1);
      for (const [href] of push.mock.calls) {
        const url = new URL(String(href), 'https://x.test');
        expect(url.searchParams.has('page')).toBe(false);
        expect(url.searchParams.get('search')).toBe('Acme');
      }
      expect(clearSearch[0]).toHaveAttribute('href', '/staff/claims?status=verification');
      expect(searchForm.querySelector('input[name="page"]')).toBeNull();
    });

    it('shows no paging controls when everything fits on one page', async () => {
      mocks.countClaims.mockResolvedValue(20);
      await renderPage();
      expect(screen.queryByTestId('staff-claims-pagination')).not.toBeInTheDocument();
    });

    it('shows not found and reads no rows when the authority grants no count', async () => {
      mocks.countClaims.mockResolvedValue(null);

      await expect(renderPage()).rejects.toThrow('notFound');
      expect(mocks.getClaims).not.toHaveBeenCalled();
    });
  });
});
