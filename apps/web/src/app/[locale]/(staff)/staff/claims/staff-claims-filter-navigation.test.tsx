import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageMocks as mocks, queueFixture, setPageCopy } from './staff-claims-page.test-mocks';

import agentClaimsCatalog from '@/messages/sq/agent-claims.json';
import claimsTrackingCatalog from '@/messages/sq/claims-tracking.json';

import {
  choose,
  clickLink,
  hiddenFieldValues,
  resetNavigationHarness,
  routerPush,
  submitSearch,
  typeSearch,
} from './staff-claims-controls.fixtures';

// n18: the mounted page on page 2 of a filtered, searched queue. Every filter change and the
// search clear must start again from page 1 (no old page), keep the other filters and the
// search, and carry only the parsed filters, never the raw query.
vi.mock('@/i18n/routing', () => import('./staff-claims-controls.fixtures'));
setPageCopy('sq', { ...agentClaimsCatalog, ...claimsTrackingCatalog });

import StaffClaimsPage from './_core.entry';

const queueClaim: StaffClaimsListItem = {
  id: 'claim-21',
  claimNumber: null,
  companyName: null,
  title: 'Rast',
  status: 'verification',
  stageLabel: 'Verification',
  updatedAt: '2026-09-27T22:30:00.000Z',
  memberName: 'Anëtar',
  memberNumber: null,
  staffId: null,
  isDiasporaOrigin: true,
  diasporaCountry: null,
};

// Page 2 of three, every filter active, an untrimmed search and an unrelated raw parameter.
const PAGE_TWO_QUERY = {
  assigned: 'mine',
  diaspora: 'diaspora',
  page: '2',
  search: '  Acme  ',
  status: 'verification',
  view: 'office',
  utm_source: 'mail',
};
const KEPT_FILTERS = 'assigned=mine&status=verification&diaspora=diaspora';

async function renderPageTwo() {
  render(
    await StaffClaimsPage({
      params: Promise.resolve({ locale: 'sq' }),
      searchParams: Promise.resolve(PAGE_TWO_QUERY),
    })
  );
}

describe('StaffClaimsPage filter navigation from page 2', () => {
  beforeEach(() => {
    resetNavigationHarness();
    mocks.authorize.mockReset().mockResolvedValue(mintTestTenantAuthority('tenant-ks'));
    mocks.getSession.mockReset().mockResolvedValue({
      user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-ks', branchId: 'branch-1' },
    });
    mocks.countClaims.mockReset();
    mocks.getClaims.mockReset().mockResolvedValue(
      queueFixture({
        page: 2,
        claims: [queueClaim],
        counts: { all: 46, office: 45, member: 1, late: 0 },
      })
    );
  });

  it('renders paging, clear and search targets without the old page or raw query', async () => {
    await renderPageTwo();

    // The page really is page 2, and paging (plain links) keeps the full localized path.
    expect(screen.getByTestId('staff-claims-page-status')).toHaveTextContent('Faqja 2 nga 3');
    expect(screen.getByTestId('staff-claims-page-previous')).toHaveAttribute(
      'href',
      `/sq/staff/claims?${KEPT_FILTERS}&search=Acme&view=office`
    );
    expect(screen.getByTestId('staff-claims-page-next')).toHaveAttribute(
      'href',
      `/sq/staff/claims?${KEPT_FILTERS}&search=Acme&view=office&page=3`
    );

    const clearSearch = screen.getByRole('link', { name: 'Pastro' });
    expect(clearSearch).toHaveAttribute('href', `/staff/claims?${KEPT_FILTERS}&view=office`);

    // The native (no-script) search posts only the parsed filters to the localized path.
    expect(screen.getByTestId('staff-claims-search-form')).toHaveAttribute(
      'action',
      '/sq/staff/claims'
    );
    expect(hiddenFieldValues()).toEqual({
      assigned: 'mine',
      diaspora: 'diaspora',
      status: 'verification',
      view: 'office',
    });
    expect(screen.getByTestId('staff-claims-search-input')).toHaveValue('Acme');
  });

  // Each choice goes to the address its link had: locale-relative, from page 1, parsed filters only.
  it.each([
    ['status', 'evaluation', 'assigned=mine&status=evaluation&diaspora=diaspora&search=Acme'],
    ['status', 'all', 'assigned=mine&diaspora=diaspora&search=Acme'],
    [
      'assignment',
      'unassigned',
      'assigned=unassigned&status=verification&diaspora=diaspora&search=Acme',
    ],
    ['assignment', 'all', 'status=verification&diaspora=diaspora&search=Acme'],
    ['diaspora', 'all', 'assigned=mine&status=verification&search=Acme'],
  ])('choosing %s "%s" navigates to page 1 of the new result', async (group, value, query) => {
    await renderPageTwo();

    await choose(group, value);

    expect(routerPush).toHaveBeenCalledExactlyOnceWith(`/staff/claims?${query}&view=office`);
  });

  it('clearing the search keeps the filters and drops the old page', async () => {
    await renderPageTwo();

    expect(await clickLink(screen.getByRole('link', { name: 'Pastro' }))).toBe(false);

    expect(routerPush).toHaveBeenCalledExactlyOnceWith(`/staff/claims?${KEPT_FILTERS}&view=office`);
    expect(screen.getByTestId('staff-claims-search-input')).toHaveValue('');
  });

  it('a new search keeps the filters and drops the old page', async () => {
    await renderPageTwo();

    typeSearch('Beta');
    expect(await submitSearch()).toBe(false);

    expect(routerPush).toHaveBeenCalledExactlyOnceWith(
      `/staff/claims?${KEPT_FILTERS}&view=office&search=Beta`
    );
  });
});
