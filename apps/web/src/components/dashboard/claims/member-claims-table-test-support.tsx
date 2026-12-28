import claims from '@/messages/en/claims.json';
import common from '@/messages/en/common.json';
import claimsSq from '@/messages/sq/claims.json';
import commonSq from '@/messages/sq/common.json';
import trackingEn from '@/messages/en/claims-tracking.json';
import trackingSq from '@/messages/sq/claims-tracking.json';
import { FIXTURE_MEMBER_VIEWER } from '@/test/fixtures/claims-list-wire';
import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';

export const catalogues = {
  en: { ...claims, ...common, ...trackingEn },
  sq: { ...claimsSq, ...commonSq, ...trackingSq },
};

export const navigation = {
  query: '',
  push: vi.fn(),
  searchParams: new URLSearchParams(),
};

export function nextNavigationMock() {
  return { useSearchParams: () => new URLSearchParams(navigation.query) };
}

export function unitNextNavigationMock() {
  return { useSearchParams: () => navigation.searchParams };
}

export function routingMock() {
  return {
    Link: ({
      children,
      prefetch: _prefetch,
      ...props
    }: ComponentProps<'a'> & { prefetch?: boolean }) => <a {...props}>{children}</a>,
    usePathname: () => '/member/claims',
    useRouter: () => ({ push: navigation.push }),
  };
}

export function claimStatusBadgeMock() {
  return { ClaimStatusBadge: ({ status }: { status: string }) => <span>{status}</span> };
}

export async function reactQueryMock(
  importOriginal: () => Promise<typeof import('@tanstack/react-query')>
) {
  const query = await importOriginal();
  const client = new query.QueryClient();
  return { ...query, useQuery: vi.fn(), useQueryClient: () => client };
}

export function claimsApiMock() {
  return { fetchClaims: vi.fn() };
}

export function intlMock() {
  return {
    useLocale: () => 'en',
    useTranslations: () =>
      Object.assign(
        (key: string) => {
          const translations: Record<string, string> = {
            'detail.continuity.caseLabel': 'Case',
            'table.company': 'Company',
            'table.category': 'Category',
            'table.status': 'Status',
            'table.amount': 'Amount',
            'table.created': 'Created',
            'table.unavailable': 'Unavailable',
            'empty.title': 'No claims yet',
            'empty.description': 'Start by creating your first claim',
            'empty.filtered': 'No claims match your filters',
            'empty.createFirst': 'Create First Claim',
            showing: 'Showing',
            claim: 'claim',
            claimsPlural: 'claims',
            loading: 'Loading...',
            processing: 'Processing...',
            'errors.generic': 'An error occurred',
            tryAgain: 'Try Again',
            previous: 'Previous',
            next: 'Next',
            'pagination.pageOf': 'Page {page} of {total}',
            auto: 'Auto',
            travel: 'Travel',
          };
          return translations[key] || key;
        },
        { has: (key: string) => key === 'auto' || key === 'travel' }
      ),
  };
}

export function resetUnitNavigation() {
  vi.clearAllMocks();
  navigation.searchParams = new URLSearchParams();
}

export async function setupApiTable() {
  // A mock factory can import this module while evaluating either component.
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { NextIntlClientProvider } = await import('next-intl');
  const { ClaimsFilters } = await import('./claims-filters');
  const { CasePhase } = await import('@/components/case-phase/CasePhase');
  const { MemberClaimsTable } = await import('./member-claims-table');

  beforeEach(() => {
    vi.clearAllMocks();
    navigation.query = '';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  return function renderTable(
    locale: keyof typeof catalogues = 'en',
    withFilters: boolean | 'compact' = false,
    staleTime = 0
  ) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime } },
    });
    let viewer = FIXTURE_MEMBER_VIEWER;
    const phases = Object.fromEntries(
      (['sent', 'draft'] as const).map(phase => [
        phase,
        {
          neutral: <CasePhase phase={phase} turn={null} size="small" />,
          you: <CasePhase phase={phase} turn="you" size="small" />,
          office: <CasePhase phase={phase} turn="office" size="small" />,
        },
      ])
    );
    const tree = () => (
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale={locale} messages={catalogues[locale]}>
          {withFilters === true ? <ClaimsFilters /> : null}
          <MemberClaimsTable
            phases={phases}
            viewer={viewer}
            newCaseAction={
              withFilters === 'compact' ? catalogues[locale].claims.memberList.newCase : undefined
            }
          />
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
    const view = render(tree());
    return {
      queryClient,
      commit(query: string, nextViewer = viewer) {
        navigation.query = query;
        viewer = nextViewer;
        view.rerender(tree());
      },
    };
  };
}

export function rowFor(text: string) {
  const row = screen.getByText(text).closest('tr');
  if (!row) throw new Error('Expected claim table row');
  return row;
}

export function mockFetch(body: unknown, init: { ok?: boolean } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: init.ok ?? true, json: () => Promise.resolve(body) })
  );
}

export function deferFetch() {
  let finish!: (response: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(
    new Promise<Response>(resolve => {
      finish = resolve;
    })
  );
  return finish;
}

export const mockClaims = [
  {
    id: 'claim-1',
    title: 'Car Accident',
    companyName: 'State Farm',
    category: 'auto',
    status: 'submitted',
    claimAmount: '5000',
    currency: 'EUR',
    createdAt: '2024-01-15T10:00:00Z',
  },
  {
    id: 'claim-2',
    title: 'Flight Delay',
    companyName: 'Lufthansa',
    category: 'travel',
    status: 'verification',
    claimAmount: '600',
    currency: 'EUR',
    createdAt: '2024-01-14T10:00:00Z',
  },
];
