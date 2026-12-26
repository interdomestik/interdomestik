import {
  catalogues,
  mockFetch,
  navigation,
  rowFor,
} from '@/components/dashboard/claims/member-claims-table-test-support';
import { wireResponse, wireRow } from '@/test/fixtures/claims-list-wire';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClaimsPage from './_core.entry';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  pending: vi.fn(),
  capture: vi.fn(),
}));
const loadTableMocks = vi.hoisted(
  () => () => import('@/components/dashboard/claims/member-claims-table-test-support')
);

vi.unmock('next-intl');
vi.mock('next/navigation', async () => (await loadTableMocks()).nextNavigationMock());
vi.mock('@/i18n/routing', async () => (await loadTableMocks()).routingMock());
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => null,
}));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: mocks.admit,
}));
vi.mock('./new-case-entry.server', () => ({
  resolveMemberNewCaseEntry: async () => ({ href: '/member/claims/new', kind: 'case' }),
}));
vi.mock('@interdomestik/domain-claims', () => ({
  getMemberPendingInformationRequest: mocks.pending,
}));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
  setRequestLocale: vi.fn(),
}));

const authority = Object.freeze({ fixture: 'admitted-member-authority' });
const params = Promise.resolve({ locale: 'sq' });
const you = 'Radha juaj';
const office = 'Punon zyra';

function pendingRequest(claimId: string, ...otherIds: string[]) {
  return {
    claimId,
    requestId: 'request-1',
    requestedInformation: 'Repair estimate',
    explanationForMember: 'For comparison',
    dueAt: '2096-12-29T11:00:00.000Z',
    waitingClaimIds: [claimId, ...otherIds],
  };
}

async function renderClaims() {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = await ClaimsPage({ params });
  render(
    <QueryClientProvider client={query}>
      <NextIntlClientProvider locale="sq" messages={catalogues.sq} timeZone="Europe/Skopje">
        {page}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

describe('member claims list phases', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    navigation.query = '';
    mocks.admit.mockResolvedValue({
      ok: true,
      authorized: {
        authority,
        session: { user: { role: 'member', id: 'member-1', tenantId: 'tenant-1' } },
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the member and office turns on their own rows using the admitted authority', async () => {
    mocks.pending.mockResolvedValue(pendingRequest('off-list', 'claim-1'));
    mockFetch(wireResponse([wireRow(), wireRow({ id: 'claim-2', title: 'Office case' })]));

    await renderClaims();

    await screen.findByRole('link', { name: 'Flight Delay' });
    expect(await within(rowFor('Flight Delay')).findByText(you)).toBeVisible();
    expect(await within(rowFor('Office case')).findByText(office)).toBeVisible();
    expect(mocks.pending).toHaveBeenCalledExactlyOnceWith(authority);
  });

  it('keeps the phase and names neither turn when the read fails', async () => {
    const error = new Error('Request read failed');
    mocks.pending.mockRejectedValue(error);
    mockFetch(wireResponse([wireRow()]));

    await renderClaims();

    await screen.findByRole('link', { name: 'Flight Delay' });
    const phase = await within(rowFor('Flight Delay')).findByTestId('case-phase-small');
    expect(phase).not.toHaveTextContent(you);
    expect(phase).not.toHaveTextContent(office);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('shows the list without turn words while requests load and adds the turn on completion', async () => {
    let finish!: (request: ReturnType<typeof pendingRequest>) => void;
    mocks.pending.mockReturnValue(
      new Promise<ReturnType<typeof pendingRequest>>(resolve => {
        finish = resolve;
      })
    );
    mockFetch(wireResponse([wireRow()]));
    await renderClaims();

    await screen.findByRole('link', { name: 'Flight Delay' });
    expect(await within(rowFor('Flight Delay')).findByTestId('case-phase-small')).toBeVisible();
    expect(screen.queryByText(office)).not.toBeInTheDocument();
    expect(screen.queryByText(you)).not.toBeInTheDocument();

    await act(async () => finish(pendingRequest('off-list')));
    expect(await within(rowFor('Flight Delay')).findByText(office)).toBeVisible();
  });

  it('labels the waiting case when the URL opens page two', async () => {
    navigation.query = 'page=2';
    mocks.pending.mockResolvedValue(pendingRequest('page-two'));
    mockFetch({
      ...wireResponse([wireRow({ id: 'page-two', title: 'Second-page case' })]),
      page: 2,
      totalPages: 2,
    });
    await renderClaims();
    await screen.findByRole('link', { name: 'Second-page case' });
    expect(await within(rowFor('Second-page case')).findByText(you)).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('page=2'), expect.anything());
    expect(mocks.pending).toHaveBeenCalledOnce();
  });

  it.each([null, pendingRequest('off-list')])(
    'labels the visible case as the office turn when no request targets it (%j)',
    async request => {
      mocks.pending.mockResolvedValue(request);
      mockFetch(wireResponse([wireRow()]));

      await renderClaims();

      await screen.findByRole('link', { name: 'Flight Delay' });
      expect(await within(rowFor('Flight Delay')).findByText(office)).toBeVisible();
      expect(screen.queryByText(you)).not.toBeInTheDocument();
      expect(screen.getAllByTestId('case-phase-small')).toHaveLength(1);
      expect(mocks.pending).toHaveBeenCalledExactlyOnceWith(authority);
    }
  );
});
