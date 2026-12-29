import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import claims from '@/messages/en/claims.json';
import common from '@/messages/en/common.json';
import tracking from '@/messages/en/claims-tracking.json';
import { MemberCaseSnapshotChanged } from '@/server/domains/claims/member-list-query';
import ClaimsPage from './_core.entry';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  list: vi.fn(),
  capture: vi.fn(),
  fetch: vi.fn(),
  query: {} as Record<string, string>,
  redirect: vi.fn(),
}));

vi.unmock('next-intl');
vi.mock('next-intl/server', () => ({
  getTranslations: ({ namespace }: { namespace: string }) =>
    Promise.resolve((key: string) => `${namespace}.${key}`),
  setRequestLocale: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/en/member/claims',
  useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock('next/form', () => ({ default: 'form' }));
vi.mock('@/i18n/routing', () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
  Link: (props: ComponentProps<'a'>) => <a {...props} data-router-link="true" />,
  redirect: mocks.redirect,
  usePathname: () => '/member/claims',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: mocks.admit,
}));
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => <div data-testid="acceptance-step-ready" />,
}));
vi.mock('@/server/domains/claims/member-list', () => ({ getMemberCases: mocks.list }));
vi.mock('@/server/domains/claims/member-list-query', () => ({
  MemberCaseSnapshotChanged: class MemberCaseSnapshotChanged extends Error {},
}));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('./new-case-entry.server', () => ({
  resolveMemberNewCaseEntry: () =>
    Promise.resolve({ href: '/member/membership', kind: 'membership' }),
}));

const authorized = {
  authority: { fixture: 'admitted-member-authority' },
  session: { user: { id: 'member-1', tenantId: 'tenant-1', role: 'member' } },
};
const row = {
  id: 'case-1',
  status: 'evaluation',
  title: 'Glass damage',
  amount: '150',
  currency: 'EUR',
  createdAt: new Date('2026-12-01'),
  requestedInformation: 'Repair estimate',
};
const nextRequest = {
  claimId: 'different-page',
  requestId: 'request-b',
  requestedInformation: 'Photo of the glass',
  dueAt: new Date('2026-12-30'),
};
const answer = {
  rows: [row],
  pagination: { page: 2, perPage: 10, totalCount: 25, totalPages: 3 },
  memberCounts: { all: 25, 'your-turn': 7, office: 12, closed: 6 },
  nextRequest,
};

async function show(query: Record<string, string> = {}) {
  mocks.query = query;
  const props = { params: Promise.resolve({ locale: 'en' }), searchParams: Promise.resolve(query) };
  const page = await ClaimsPage(props);
  render(
    <NextIntlClientProvider
      locale="en"
      timeZone="Europe/Skopje"
      messages={{ ...claims, ...common, ...tracking }}
    >
      {page}
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-member-viewer-key');
  vi.stubGlobal('fetch', mocks.fetch.mockResolvedValue({ ok: false }));
  mocks.list.mockReset().mockResolvedValue(answer);
  mocks.admit.mockResolvedValue({ ok: true, authorized });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('server-rendered member cases', () => {
  it('reads once for the address and renders counts, phase, and rows from that read', async () => {
    await show({ status: 'your-turn', search: 'Glass', page: '2' });
    expect(mocks.list).toHaveBeenCalledExactlyOnceWith(authorized, {
      memberBucket: 'your-turn',
      statusFilter: undefined,
      search: 'Glass',
      page: 2,
      perPage: 10,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('member-case-filter-your-turn')).toHaveTextContent('7');
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveValue('Glass');
    expect(within(screen.getByTestId('member-case-row')).getByText('Glass damage')).toBeVisible();
    expect(screen.getByTestId('member-case-row')).toHaveAttribute('data-case-waiting', 'true');
    expect(screen.queryByTestId('member-cases-next-request')).toBeNull();
    expect(screen.getByTestId('member-claims-page-next')).toHaveAttribute(
      'href',
      '/member/claims?status=your-turn&search=Glass&page=3'
    );
  });

  it('shows the next request even when its case belongs to a different page', async () => {
    await show();
    const next = screen.getByTestId('member-cases-next-request-upload');
    expect(
      screen.getAllByRole('link').filter(link => !link.hasAttribute('data-router-link'))
    ).toEqual([next]);
    expect(next).toHaveAttribute(
      'href',
      '/en/member/claims/different-page/upload?request=request-b&step=next'
    );
  });

  it('keeps filters and retries the full address without showing counts, rows, next step or empty state', async () => {
    mocks.list.mockRejectedValue(new Error('unavailable'));
    await show({ status: 'office', search: 'Glass & paint', page: '2', extra: '1' });
    expect(mocks.list).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByTestId('member-claims-read-failed').querySelector('a')).toHaveAttribute(
      'href',
      '/en/member/claims?status=office&search=Glass+%26+paint&page=2&extra=1'
    );
    expect(screen.getByTestId('member-case-filter-office')).not.toHaveTextContent('12');
    for (const testId of ['member-case-row', 'member-cases-next-request', 'member-claims-empty']) {
      expect(screen.queryByTestId(testId)).toBeNull();
    }
  });

  it.each([2, 3])(
    'tries the changed snapshot %i times before showing one result',
    async failures => {
      for (let i = 0; i < failures; i++)
        mocks.list.mockRejectedValueOnce(new MemberCaseSnapshotChanged());
      await show();
      expect(mocks.list).toHaveBeenCalledTimes(3);
      if (failures === 2) {
        expect(screen.getAllByTestId('member-case-row')).toHaveLength(1);
        expect(screen.getByTestId('member-cases-next-request-upload')).toBeVisible();
      } else {
        expect(screen.getByRole('alert')).toBeVisible();
        expect(screen.queryByTestId('member-case-row')).toBeNull();
      }
    }
  );

  it.each(['1.5', '-1', '0', 'NaN', '99999999999999999'])(
    'normalizes invalid page %s and unknown status',
    async page => {
      await show({ page, status: 'unknown' });
      expect(mocks.list).toHaveBeenCalledExactlyOnceWith(
        authorized,
        expect.objectContaining({
          page: 1,
          memberBucket: undefined,
          statusFilter: undefined,
        })
      );
      expect(screen.getByTestId('member-case-filter-all')).toHaveAttribute('aria-current', 'page');
    }
  );

  it('shows a true empty state with the membership entry', async () => {
    mocks.list.mockResolvedValue({
      ...answer,
      rows: [],
      nextRequest: null,
      pagination: { ...answer.pagination, page: 1, totalPages: 0, totalCount: 0 },
      memberCounts: { all: 0, 'your-turn': 0, office: 0, closed: 0 },
    });
    await show();
    expect(screen.getByTestId('member-claims-empty')).toBeVisible();
    expect(screen.getByTestId('create-claim-button')).toHaveAttribute('href', '/member/membership');
  });

  it('asks for acceptance before a read', async () => {
    mocks.admit.mockResolvedValue({ ok: false });
    await show();
    expect(screen.getByTestId('acceptance-step-ready')).toBeVisible();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it.each(['unknown', 'agent'])('does not query for %s', async role => {
    mocks.admit.mockResolvedValue({
      ok: true,
      authorized: {
        ...authorized,
        session: { user: { ...authorized.session.user, role } },
      },
    });
    await show();
    expect(mocks.list).not.toHaveBeenCalled();
  });
});
