import {
  catalogues,
  deferFetch,
  mockFetch,
  navigation,
  rowFor,
} from '@/components/dashboard/claims/member-claims-table-test-support';
import { MEMBER_CASE_FILTERS } from '@/lib/api/member-case-filters';
import common from '@/messages/sq/common.json';
import { memberListViewer } from '@/server/domains/claims/member-list-viewer';
import { wireResponse as claimsWireResponse, wireRow } from '@/test/fixtures/claims-list-wire';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClaimsPage from './_core.entry';

const admit = vi.hoisted(() => vi.fn());
const loadTableMocks = vi.hoisted(
  () => () => import('@/components/dashboard/claims/member-claims-table-test-support')
);

vi.unmock('next-intl');
vi.mock('next/navigation', async () => (await loadTableMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadTableMocks()).routingMock());
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: admit,
}));
vi.mock('./new-case-entry.server', () => ({
  resolveMemberNewCaseEntry: () => Promise.resolve({ href: '/member/claims/new', kind: 'case' }),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
  setRequestLocale: vi.fn(),
}));

const authority = Object.freeze({ fixture: 'admitted-member-authority' });
const user = { role: 'member', id: 'member-1', tenantId: 'tenant-1' };
const params = Promise.resolve({ locale: 'sq' });
const you = 'Radha juaj';
const office = 'Punon zyra';

function wireResponse(rows: Parameters<typeof claimsWireResponse>[0]) {
  return claimsWireResponse(rows, memberListViewer(user));
}

async function renderClaims() {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = await ClaimsPage({ params });
  const tree = () => (
    <QueryClientProvider client={query}>
      <NextIntlClientProvider locale="sq" messages={catalogues.sq} timeZone="Europe/Skopje">
        {page}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  return (search: string) => {
    navigation.query = search;
    view.rerender(tree());
  };
}

const rows = [
  wireRow({ title: 'Member case', waitingForMember: true }),
  wireRow({ id: 'court', status: 'court', title: 'Office case', waitingForMember: false }),
  wireRow({ id: 'paid', status: 'resolved', title: 'Solved case', waitingForMember: false }),
  wireRow({ id: 'refused', status: 'rejected', title: 'Refused case', waitingForMember: false }),
];

describe('member claims list phases', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-member-viewer-key');
    navigation.query = '';
    admit.mockResolvedValue({
      ok: true,
      authorized: {
        authority,
        session: { user },
      },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('puts the waiting case first with its turn and the true end words, without a request preview', async () => {
    mockFetch(
      wireResponse([{ ...rows[0], requestedInformation: 'Repair estimate' }, ...rows.slice(1)])
    );
    await renderClaims();

    await screen.findByRole('link', { name: 'Member case' }, { timeout: 5_000 });
    expect(screen.getAllByTestId('member-case-row')[0]).toBe(rowFor('Member case'));
    expect(rowFor('Member case')).toHaveAttribute('data-case-waiting', 'true');
    expect(within(rowFor('Member case')).getByText(you)).toBeVisible();
    expect(within(rowFor('Member case')).queryByText('Repair estimate')).not.toBeInTheDocument();
    expect(within(rowFor('Office case')).getByText(office)).toBeVisible();
    expect(within(rowFor('Solved case')).getByText('Zgjidhur')).toBeVisible();
    expect(within(rowFor('Refused case')).getByText('Refuzuar')).toBeVisible();
    expect(admit).toHaveBeenCalledOnce();
  });

  it('suppresses counts and rows on a failed read', async () => {
    mockFetch({ success: false, error: 'Request read failed' }, { ok: false });
    await renderClaims();
    await screen.findByRole('alert');
    expect(screen.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    expect(screen.getByTestId('member-case-filter-your-turn')).toHaveTextContent(/^Radha juaj$/);
    expect(screen.getByTestId('member-case-filter-office')).toHaveTextContent(/^Punon zyra$/);
  });

  it('waits for the single read before naming turns', async () => {
    mockFetch({});
    const finish = deferFetch();
    await renderClaims();
    expect(screen.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    await act(() =>
      Promise.resolve(
        finish({ ok: true, json: () => Promise.resolve(wireResponse(rows)) } as Response)
      )
    );
    await screen.findByRole('link', { name: 'Office case' });
    expect(within(rowFor('Office case')).getByText(office)).toBeVisible();
  });

  it('uses full-scope counts while retaining page two and the search address', async () => {
    navigation.query = 'page=2&search=case';
    mockFetch({
      ...wireResponse([rows[0]!]),
      page: 2,
      totalCount: 12,
      totalPages: 2,
      memberCounts: { all: 12, 'your-turn': 11, office: 1, closed: 0 },
    });
    await renderClaims();
    await screen.findByRole('link', { name: 'Member case' }, { timeout: 5_000 });
    expect(within(rowFor('Member case')).getByText(you)).toBeVisible();
    expect(screen.getByTestId('member-case-filter-your-turn')).toHaveTextContent('11');
    expect(screen.getByTestId('member-claims-search-input')).toHaveValue('case');
    expect(screen.getByRole('button', { name: common.common.filter })).toBeVisible();
    expect(screen.getByTestId('member-claims-page-previous')).toHaveAttribute(
      'href',
      '/member/claims?search=case'
    );
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('page=2'), expect.anything());
  });

  it.each([
    ['all', rows],
    ['your-turn', rows.slice(0, 1)],
    ['office', rows.slice(1, 2)],
    ['closed', rows.slice(2)],
  ] as const)('matches the %s count to the matching cases', async (key, matches) => {
    const counts = wireResponse(rows).memberCounts;
    mockFetch({ ...wireResponse([...matches]), memberCounts: counts });
    navigation.query = key === 'all' ? '' : `status=${key}`;
    await renderClaims();
    await screen.findByTestId('member-claims-table-region');
    const filter = screen.getByTestId(`member-case-filter-${key}`);
    expect(filter).toHaveAttribute('aria-pressed', 'true');
    expect(filter.querySelector('strong')).toHaveTextContent(String(matches.length));
    expect(screen.getAllByTestId('member-case-row')).toHaveLength(matches.length);
    for (const row of matches)
      expect(screen.getByRole('link', { name: String(row.title) })).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('memberView=1'), expect.anything());
  });

  it('keeps the intake and filters with no cases and omits the unused search', async () => {
    mockFetch(wireResponse([]));
    await renderClaims();
    await screen.findByTestId('member-claims-empty');
    expect(screen.queryByTestId('member-claims-search-input')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: common.common.filter })).not.toBeInTheDocument();
    expect(screen.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    for (const key of MEMBER_CASE_FILTERS)
      expect(
        screen.getByTestId(`member-case-filter-${key}`).querySelector('strong')
      ).toHaveTextContent('0');
    expect(screen.getByTestId('create-claim-button')).toHaveAttribute('href', '/member/claims/new');
    fireEvent.click(screen.getByTestId('member-case-filter-office'));
    expect(navigation.push).toHaveBeenCalledWith('/member/claims?status=office', { scroll: false });
  });

  it('keeps the advanced filter available on a small list with an exact status selected', async () => {
    navigation.query = 'status=court';
    mockFetch(wireResponse([rows[1]!]));
    await renderClaims();
    await screen.findByRole('link', { name: 'Office case' });
    expect(screen.queryByTestId('member-claims-search-input')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Filtro/u }));
    expect(screen.getByTestId('member-claims-status-filter-court')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});
