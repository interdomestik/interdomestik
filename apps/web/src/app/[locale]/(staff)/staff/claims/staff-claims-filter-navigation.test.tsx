import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import agentClaimsCatalog from '@/messages/sq/agent-claims.json';
import claimsTrackingCatalog from '@/messages/sq/claims-tracking.json';

import {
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
const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  getSession: vi.fn(),
  getClaims: vi.fn(),
  getAttention: vi.fn(),
  countClaims: vi.fn(),
}));

vi.mock('@/i18n/routing', () => import('./staff-claims-controls.fixtures'));
vi.mock('@/features/staff/claims/server/authorize-staff-claim-page', () => ({
  authorizeStaffClaimPage: mocks.authorize,
}));
vi.mock('@/components/shell/session', () => ({
  getSessionSafe: mocks.getSession,
  requireSessionOrRedirect: (session: unknown) => session,
}));
vi.mock('@interdomestik/domain-claims', () => ({
  ACTIONABLE_CLAIM_STATUSES: ['submitted', 'verification', 'evaluation', 'negotiation', 'court'],
  countStaffClaims: mocks.countClaims,
  getStaffClaimsList: mocks.getClaims,
  getAssignedStaffClaimAttention: mocks.getAttention,
  parseDiasporaOriginFilter: (value?: string | null) => (value === 'diaspora' ? 'diaspora' : 'all'),
}));
vi.mock('@/components/dashboard/claims/claim-status-badge', () => ({
  ClaimStatusBadge: ({ status }: Readonly<{ status: string | null }>) => <span>{status}</span>,
}));
vi.mock('next-intl/server', async () => {
  // The shared setup mocks next-intl; the page copy comes from the real Albanian catalogues.
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
  const messages = { ...agentClaimsCatalog, ...claimsTrackingCatalog };
  return {
    setRequestLocale: vi.fn(),
    getTranslations: vi.fn((args: Readonly<{ locale: string; namespace: string }>) =>
      Promise.resolve(
        createTranslator({ locale: 'sq', messages, namespace: args.namespace as never })
      )
    ),
  };
});
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
}));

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

function filterLinks() {
  return ['assignment', 'status', 'diaspora'].flatMap(group =>
    within(screen.getByTestId(`staff-claims-${group}-filters`)).getAllByRole('link')
  );
}

describe('StaffClaimsPage filter navigation from page 2', () => {
  beforeEach(() => {
    resetNavigationHarness();
    mocks.authorize.mockReset().mockResolvedValue(mintTestTenantAuthority('tenant-ks'));
    mocks.getSession.mockReset().mockResolvedValue({
      user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-ks', branchId: 'branch-1' },
    });
    mocks.countClaims.mockReset().mockResolvedValue(45);
    mocks.getClaims.mockReset().mockResolvedValue([queueClaim]);
    mocks.getAttention.mockReset().mockResolvedValue({});
  });

  it('renders filter, clear and search targets without the old page or raw query', async () => {
    await renderPageTwo();

    // The page really is page 2, and paging (plain links) keeps the full localized path.
    expect(screen.getByTestId('staff-claims-page-status')).toHaveTextContent('Faqja 2 nga 3');
    expect(screen.getByTestId('staff-claims-page-previous')).toHaveAttribute(
      'href',
      `/sq/staff/claims?${KEPT_FILTERS}&search=Acme`
    );
    expect(screen.getByTestId('staff-claims-page-next')).toHaveAttribute(
      'href',
      `/sq/staff/claims?${KEPT_FILTERS}&search=Acme&page=3`
    );

    // Locale-aware links stay locale-relative: the routing Link adds the locale once.
    expect(screen.getByTestId('staff-claims-status-filter-evaluation')).toHaveAttribute(
      'href',
      '/staff/claims?assigned=mine&status=evaluation&diaspora=diaspora&search=Acme'
    );
    expect(screen.getByTestId('staff-claims-status-filter-all')).toHaveAttribute(
      'href',
      '/staff/claims?assigned=mine&diaspora=diaspora&search=Acme'
    );
    expect(screen.getByTestId('staff-claims-assigned-filter-unassigned')).toHaveAttribute(
      'href',
      '/staff/claims?assigned=unassigned&status=verification&diaspora=diaspora&search=Acme'
    );
    expect(screen.getByTestId('staff-claims-assigned-filter-all')).toHaveAttribute(
      'href',
      '/staff/claims?status=verification&diaspora=diaspora&search=Acme'
    );
    expect(screen.getByTestId('staff-claims-diaspora-filter-all')).toHaveAttribute(
      'href',
      '/staff/claims?assigned=mine&status=verification&search=Acme'
    );
    const clearSearch = screen.getByRole('link', { name: 'Pastro' });
    expect(clearSearch).toHaveAttribute('href', `/staff/claims?${KEPT_FILTERS}`);

    for (const link of [...filterLinks(), clearSearch]) {
      const href = link.getAttribute('href') ?? '';
      expect(href.startsWith('/staff/claims')).toBe(true);
      expect(href).not.toMatch(/[?&]page=/);
      expect(href).not.toContain('utm_source');
    }

    // The native (no-script) search posts only the parsed filters to the localized path.
    expect(screen.getByTestId('staff-claims-search-form')).toHaveAttribute(
      'action',
      '/sq/staff/claims'
    );
    expect(hiddenFieldValues()).toEqual({
      assigned: 'mine',
      diaspora: 'diaspora',
      status: 'verification',
    });
    expect(screen.getByTestId('staff-claims-search-input')).toHaveValue('Acme');
  });

  it.each([
    [
      'a status',
      'staff-claims-status-filter-evaluation',
      '/staff/claims?assigned=mine&status=evaluation&diaspora=diaspora&search=Acme',
    ],
    [
      'an assignment',
      'staff-claims-assigned-filter-unassigned',
      '/staff/claims?assigned=unassigned&status=verification&diaspora=diaspora&search=Acme',
    ],
    [
      'an origin',
      'staff-claims-diaspora-filter-all',
      '/staff/claims?assigned=mine&status=verification&search=Acme',
    ],
  ])('selecting %s filter navigates to page 1 of the new result', async (_kind, testId, href) => {
    await renderPageTwo();

    expect(await clickLink(screen.getByTestId(testId))).toBe(false);

    expect(routerPush).toHaveBeenCalledExactlyOnceWith(href);
  });

  it('clearing the search keeps the filters and drops the old page', async () => {
    await renderPageTwo();

    expect(await clickLink(screen.getByRole('link', { name: 'Pastro' }))).toBe(false);

    expect(routerPush).toHaveBeenCalledExactlyOnceWith(`/staff/claims?${KEPT_FILTERS}`);
    expect(screen.getByTestId('staff-claims-search-input')).toHaveValue('');
  });

  it('a new search keeps the filters and drops the old page', async () => {
    await renderPageTwo();

    typeSearch('Beta');
    expect(await submitSearch()).toBe(false);

    expect(routerPush).toHaveBeenCalledExactlyOnceWith(`/staff/claims?${KEPT_FILTERS}&search=Beta`);
  });
});
