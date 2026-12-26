import { render, screen, within } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';

import adminMessages from '@/messages/en/admin-claims.json';
import commonMessages from '@/messages/en/common.json';

import type { ClaimOperationalRow } from '../types';
import { STATS, okResponse } from './__tests__/admin-claims-page-fixtures';
import AdminClaimsV2Page from './AdminClaimsV2Page';

const state = vi.hoisted(() => ({ getAdminClaimsV2: vi.fn() }));
const messages = { ...adminMessages, ...commonMessages };

vi.unmock('next-intl');
vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: () =>
        Promise.resolve({
          session: { id: 'session-1' },
          user: { id: 'user-1', tenantId: 'tenant-1', role: 'admin' },
        }),
    },
  },
}));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next-intl/server', () => ({
  getTranslations: (namespace: 'admin.claims_page' | 'common') =>
    Promise.resolve(createTranslator({ locale: 'en', messages, namespace })),
}));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({}), Link: 'a' }));
vi.mock('../server', async () => ({
  ...(await vi.importActual<typeof import('../server/claimVisibility')>(
    '../server/claimVisibility'
  )),
  getAdminClaimsV2: state.getAdminClaimsV2,
}));
vi.mock('@/components/admin/claims/claims-filters', () => ({ AdminClaimsFilters: () => null }));
vi.mock('./ClaimsLifecycleTabs', () => ({ ClaimsLifecycleTabs: () => null }));
vi.mock('./ops/OpsCenterPage', () => ({ default: () => null }));

const filters = {
  status: 'active',
  assigned: 'unassigned',
  lifecycle: 'legal',
  search: 'Ana & Besa #1',
  diaspora: 'diaspora',
  view: 'list',
};
const filterQuery =
  '?status=active&assigned=unassigned&lifecycle=legal&search=Ana+%26+Besa+%231&diaspora=diaspora&view=list';

const claim: ClaimOperationalRow = {
  id: 'c-1',
  code: 'CLM-0001',
  claimNumber: null,
  title: 'Flight delay',
  lifecycleStage: 'legal',
  stageStartedAt: null,
  daysInStage: 2,
  ownerRole: 'staff',
  ownerName: null,
  assigneeId: 'user-1',
  isStuck: false,
  hasSlaBreach: false,
  isUnassigned: false,
  waitingOn: null,
  hasCashPending: false,
  memberId: 'member-1',
  memberNumber: null,
  memberName: 'Test Member',
  memberEmail: 'member@example.test',
  branchCode: null,
  agentName: null,
  originType: 'portal',
  originRefId: null,
  originDisplayName: null,
  category: null,
  status: 'court',
};

async function renderPage(page: number, totalPages: number) {
  const totalCount = totalPages * 20;
  const rows = page > totalPages ? [] : [claim];
  const response = okResponse(rows, STATS, totalPages, totalCount);
  if (response.kind === 'ok') response.pagination.page = page;
  state.getAdminClaimsV2.mockResolvedValue(response);

  const searchParams = Promise.resolve({ ...filters, page: page === 1 ? undefined : String(page) });
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {await AdminClaimsV2Page({ searchParams })}
    </NextIntlClientProvider>
  );
}

it.each([
  { page: 1, previous: null, next: `${filterQuery}&page=2` },
  { page: 2, previous: filterQuery, next: `${filterQuery}&page=3` },
  { page: 3, previous: `${filterQuery}&page=2`, next: null },
  { page: 9, previous: `${filterQuery}&page=3`, next: null },
])('offers the available links on page $page of 3', async ({ page, previous, next }) => {
  await renderPage(page, 3);

  if (page > 3) {
    expect(screen.getByText('No operational claims for this filter.')).toBeVisible();
  }
  const nav = within(screen.getByRole('navigation', { name: `Page ${page} of 3 (60 claims)` }));
  const previousLink = nav.queryByRole('link', { name: 'Previous' });
  const nextLink = nav.queryByRole('link', { name: 'Next' });

  if (previous) expect(previousLink).toHaveAttribute('href', previous);
  else expect(previousLink).toBeNull();
  if (next) expect(nextLink).toHaveAttribute('href', next);
  else expect(nextLink).toBeNull();
});

it('has no pagination controls on the only page', async () => {
  await renderPage(1, 1);

  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('link', { name: /^(Next|Previous)$/ })).toBeNull();
});

it.each([0, 1])(
  'returns to page 1 from an out-of-range page with %i available pages',
  async totalPages => {
    await renderPage(9, totalPages);

    expect(screen.getByText('No operational claims for this filter.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute('href', filterQuery);
    expect(screen.queryByRole('link', { name: 'Next' })).toBeNull();
  }
);

it('loads the same list for a legacy assignment URL as for All', async () => {
  state.getAdminClaimsV2.mockClear();
  state.getAdminClaimsV2.mockResolvedValue(okResponse([], STATS));
  await AdminClaimsV2Page({ searchParams: Promise.resolve({ status: 'active' }) });
  const all = state.getAdminClaimsV2.mock.lastCall;

  await AdminClaimsV2Page({ searchParams: Promise.resolve({ status: 'active', assigned: 'me' }) });

  expect(state.getAdminClaimsV2).toHaveBeenCalledTimes(2);
  expect(state.getAdminClaimsV2.mock.lastCall).toEqual(all);
});
