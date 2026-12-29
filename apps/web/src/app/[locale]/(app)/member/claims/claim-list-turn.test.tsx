import {
  catalogues,
  deferFetch,
  mockFetch,
  navigation,
  rowFor,
} from '@/components/dashboard/claims/member-claims-table-test-support';
import { MEMBER_CASE_FILTERS } from '@/lib/api/member-case-filters';
import dashboard from '@/messages/sq/dashboard.json';
import common from '@/messages/sq/common.json';
import { memberListViewer } from '@/server/domains/claims/member-list-viewer';
import { wireResponse as claimsWireResponse, wireRow } from '@/test/fixtures/claims-list-wire';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClaimsPage from './_core.entry';

const { admit, pending, refresh } = vi.hoisted(() => ({
  admit: vi.fn(),
  pending: vi.fn(),
  refresh: vi.fn(),
}));
const loadTableMocks = vi.hoisted(
  () => () => import('@/components/dashboard/claims/member-claims-table-test-support')
);

vi.unmock('next-intl');
vi.mock('next/navigation', async () => (await loadTableMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => ({
  ...(await loadTableMocks()).routingMock(),
  useRouter: () => ({ push: navigation.push, refresh }),
}));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: admit,
}));
vi.mock('@interdomestik/domain-claims', () => ({ getMemberPendingInformationRequest: pending }));
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => <div data-testid="acceptance-step-ready" />,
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
  const query = new QueryClient();
  let page = await ClaimsPage({ params });
  const tree = () => (
    <QueryClientProvider client={query}>
      <NextIntlClientProvider
        locale="sq"
        messages={{ ...catalogues.sq, ...dashboard }}
        timeZone="Europe/Skopje"
      >
        {page}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  function navigate(search: string) {
    navigation.query = search;
    view.rerender(tree());
  }
  navigate.refreshPage = async () => {
    page = await ClaimsPage({ params });
    view.rerender(tree());
  };
  return navigate;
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
    pending.mockResolvedValue(null);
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

  it('links the first proven request on All and Your turn under admitted authority', async () => {
    const request = {
      claimId: 'claim-1',
      requestId: 'request-1',
      requestedInformation: 'Foto e shasisë',
      dueAt: '2096-12-29T11:00:00.000Z',
    };
    pending.mockResolvedValue({ ...request, requestId: 'stale' });
    mockFetch({ ...wireResponse(rows), nextRequest: request });
    const navigate = await renderClaims();
    const card = await screen.findByTestId('member-cases-next-request');
    expect(card).toHaveTextContent(request.requestedInformation);
    expect(card.querySelector('time')).toHaveAttribute('datetime', request.dueAt);
    expect(card).toHaveTextContent('Hapi i radhës');
    expect(card).not.toHaveTextContent('Kush vepron');
    expect(screen.getByTestId('member-cases-next-request-upload')).toHaveAttribute(
      'href',
      '/member/claims/claim-1/upload?request=request-1'
    );
    expect(pending).not.toHaveBeenCalled();
    navigate('status=your-turn');
    expect(await screen.findByTestId('member-cases-next-request')).toBeVisible();
    navigate('status=office');
    expect(screen.queryByTestId('member-cases-next-request')).not.toBeInTheDocument();
    navigate('status=your-turn&search=other');
    expect(screen.queryByTestId('member-cases-next-request')).not.toBeInTheDocument();
  });

  it('never reads request data after refused acceptance or for an unrecognized role', async () => {
    admit.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({
      ok: true,
      authorized: { authority, session: { user: { ...user, role: 'foreign' } } },
    });
    const paramsWithInjectedIdentity = Promise.resolve({
      locale: 'sq',
      userId: 'foreign',
      tenantId: 'foreign',
    });
    render(await ClaimsPage({ params: paramsWithInjectedIdentity }));
    expect(screen.getByTestId('acceptance-step-ready')).toBeInTheDocument();
    await expect(ClaimsPage({ params: paramsWithInjectedIdentity })).resolves.toBeNull();
    expect(pending).not.toHaveBeenCalled();
  });

  it('fails the entire answer and retries without refreshing the page', async () => {
    mockFetch({ success: false, error: 'Request read failed' }, { ok: false });
    await renderClaims();
    await screen.findByRole('alert', {}, { timeout: 4500 });
    expect(screen.queryByTestId('information-request-read-recovery')).not.toBeInTheDocument();
    expect(screen.queryByTestId('member-cases-next-request')).not.toBeInTheDocument();
    expect(screen.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    expect(screen.getByTestId('member-case-filter-your-turn')).toHaveTextContent(/^Radha juaj$/);
    expect(screen.getByTestId('member-case-filter-office')).toHaveTextContent(/^Punon zyra$/);

    mockFetch(wireResponse(rows.slice(1)));
    fireEvent.click(screen.getByRole('button', { name: common.common.tryAgain }));
    await screen.findByRole('link', { name: 'Office case' });
    expect(refresh).not.toHaveBeenCalled();
    expect(pending).not.toHaveBeenCalled();
    expect(screen.getByTestId('member-case-filter-your-turn')).toHaveTextContent('0');
    expect(screen.queryByTestId('member-cases-next-request')).not.toBeInTheDocument();
  });

  it('asks again when the server renders the same address', async () => {
    mockFetch(wireResponse(rows));
    const navigate = await renderClaims();
    expect(await screen.findByRole('link', { name: 'Member case' })).toBeVisible();
    const finish = deferFetch();
    await navigate.refreshPage();
    expect(screen.queryByRole('link', { name: 'Member case' })).toBeNull();
    expect(screen.getByText(common.common.loading)).toBeVisible();
    finish(Response.json(wireResponse(rows.slice(1))));
    expect(await screen.findByRole('link', { name: 'Office case' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Member case' })).toBeNull();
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
