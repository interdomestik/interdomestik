import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTranslations } from 'next-intl/server';
import type { ComponentProps } from 'react';

const h = vi.hoisted(() => ({
  shell: vi.fn(),
  session: vi.fn(() =>
    Promise.resolve({ user: { id: 'agent-1', role: 'agent', tenantId: 'tenant-1' } })
  ),
  required: vi.fn(value => value),
  membership: vi.fn(),
  list: vi.fn(),
  pending: vi.fn(() => Promise.resolve(null)),
  capture: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error('notFound');
  }),
  messages: vi.fn(() => Promise.resolve({})),
  pick: vi.fn(() => ({})),
  pass: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('next/navigation', () => ({
  redirect: h.redirect,
  notFound: h.notFound,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next-intl/server', () => ({
  getMessages: h.messages,
  getTranslations: vi.fn(() => Promise.resolve((key: string) => key)),
  setRequestLocale: vi.fn(),
}));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: h.pass,
  useLocale: () => 'sq',
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/lib/auth.server', () => ({ getCachedSession: h.session }));
vi.mock('@/components/shell/session', () => ({
  getSessionSafe: h.session,
  requireSessionOrRedirect: h.required,
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    className,
    'data-testid': testId,
  }: ComponentProps<'a'> & { 'data-testid'?: string }) => (
    <a href={href} className={className} data-testid={testId}>
      {children}
    </a>
  ),
  getPathname: () => '/sq/member/claims',
  redirect: h.redirect,
  usePathname: () => '/member/claims',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('./claims/new-case-entry.server', () => ({
  resolveMemberNewCaseEntry: vi.fn(() =>
    Promise.resolve({ href: '/member/claims/new', kind: 'case' })
  ),
}));
vi.mock('@tanstack/react-query', async importOriginal => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  const client = new actual.QueryClient();
  return { ...actual, useQuery: () => ({}), useQueryClient: () => client };
});
vi.mock('@/components/shell/navigation-feedback', () => ({ NavigationFeedback: h.pass }));
vi.mock('@/components/shell/account-tab-guard', () => ({ AccountTabGuard: h.pass }));
vi.mock('@/i18n/messages', () => ({ APP_NAMESPACES: [], pickMessages: h.pick }));
vi.mock('@/components/shell/member-role-shell', () => ({
  MemberRoleShell: ({ children, ...props }: { children: React.ReactNode }) => {
    h.shell(props);
    return children;
  },
}));
vi.mock('@interdomestik/domain-member', () => ({ getMemberPortalMembership: h.membership }));
vi.mock('@interdomestik/domain-claims', () => ({
  getMemberPendingInformationRequest: h.pending,
}));
vi.mock('@/server/domains/claims/member-list', () => ({ getMemberCases: h.list }));
vi.mock('@sentry/nextjs', () => ({ captureException: h.capture }));
vi.mock('@interdomestik/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/ui')>()),
  Button: h.pass,
}));

import DashboardLayout from './_core.entry';
import ClaimsPage from './claims/_core.entry';

function claimsPage(locale: string) {
  h.session.mockResolvedValueOnce({
    user: { id: 'fixture-member', role: 'member', tenantId: 'tenant_mk' },
  });
  return ClaimsPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({}) });
}

describe('MemberDashboard layout role handling', () => {
  beforeEach(() => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-member-viewer-key');
    h.list.mockResolvedValue({
      rows: [],
      memberCounts: { all: 0, 'your-turn': 0, office: 0, closed: 0 },
      pagination: { page: 1, perPage: 10, totalCount: 0, totalPages: 0 },
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    const tree = await claimsPage('en');
    expect(tree?.props).toMatchObject({
      refusal: { ok: false, failure: { code: 'acceptance_required' } },
    });
    expect(getTranslations).not.toHaveBeenCalled();
    expect(h.pending).not.toHaveBeenCalled();
    expect(h.list).not.toHaveBeenCalled();
  });

  it('gives the claims title and list the same phone gutter without doubling desktop padding', async () => {
    const { getByTestId } = render(await claimsPage('sq'));
    const heading = getByTestId('page-title').closest('h1');
    const head = heading?.closest('[data-slot="page-head"]');
    const body = getByTestId('member-claims-body');
    expect(head?.parentElement).toBe(body.parentElement);
    expect(body.parentElement).toHaveAttribute('data-wp18-theme', 'member');

    expect(body.parentElement).toHaveClass('px-[var(--gutter,1.25rem)]', 'md:px-0');
    // A list takes the frame's width.
    expect(body.parentElement).not.toHaveClass('max-w-5xl', 'max-w-[40rem]');
  });

  it('keeps the status filter links at least 44 pixels in both dimensions', async () => {
    const { getByTestId } = render(await claimsPage('sq'));
    const links = within(getByTestId('member-claims-filters-targets')).getAllByRole('link');
    expect(links).toHaveLength(4);
    for (const link of links) expect(link).toHaveClass('min-h-12', 'min-w-11');
  });

  it('gives the documents page the gutter of the frame', () => {
    const styles = readFileSync(
      resolve(import.meta.dirname, 'documents/member-documents.module.css'),
      'utf8'
    );
    // On a phone the page keeps the gutter itself; from 900 px the frame does.
    expect(styles).toContain('padding: 1.25rem var(--gutter, 1.25rem) 2rem;');
    expect(styles).toMatch(/@media \(min-width: 900px\) \{\s*\.page \{\s*padding: 1\.75rem 0/u);
  });

  it.each(['en', 'sq', 'mk', 'sr', 'de'])('loads claims in %s', async locale => {
    const page = render(await claimsPage(locale));

    expect(getTranslations).toHaveBeenCalledTimes(2);
    expect(getTranslations).toHaveBeenNthCalledWith(1, { locale, namespace: 'claims' });
    expect(getTranslations).toHaveBeenNthCalledWith(2, {
      locale,
      namespace: 'dashboard.portal.home',
    });
    expect(page.getByTestId('page-title')).toHaveTextContent('my_cases');
  });

  it('requires the parent app layout to share the request-scoped session source', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../_core.entry.tsx'), 'utf8');
    expect(source).toContain('await getCachedSession()');
    expect(source).not.toMatch(/auth\.api\.getSession|from '@\/lib\/auth'/u);
  });

  it.each(['sq', 'mk'])('redirects an admitted agent to the %s workspace', async locale => {
    await expect(
      DashboardLayout({ children: null, params: Promise.resolve({ locale }) })
    ).rejects.toThrow(`redirect:/${locale}/agent/workspace`);

    expect(h.session).toHaveBeenCalledTimes(1);
    expect(h.messages).not.toHaveBeenCalled();
    expect(h.shell).not.toHaveBeenCalled();
  });

  it('refuses an agent route without a supported locale', async () => {
    await expect(
      DashboardLayout({ children: null, params: Promise.resolve({ locale: 'unsupported' }) })
    ).rejects.toThrow('notFound');

    expect(h.redirect).not.toHaveBeenCalled();
    expect(h.shell).not.toHaveBeenCalled();
  });

  it.each([
    [{ bucket: 'active', grantsNewCaseAccess: true }, 'valid'],
    [{ bucket: 'trialing', grantsNewCaseAccess: true }, 'valid'],
    [{ bucket: 'active_in_grace', grantsNewCaseAccess: true }, 'attention'],
    [{ bucket: 'scheduled_cancel', grantsNewCaseAccess: true }, 'attention'],
    [{ bucket: 'active', grantsNewCaseAccess: false, coverageEnded: true }, 'inactive'],
    [{ bucket: 'none', grantsNewCaseAccess: false }, 'inactive'],
  ])('tells the frame that the membership %o is %s', async (membership, tone) => {
    h.session.mockResolvedValueOnce({
      user: { id: 'member-1', role: 'member', tenantId: 'tenant-1' },
    });
    h.membership.mockResolvedValueOnce(membership);
    const tree = await DashboardLayout({
      children: null,
      params: Promise.resolve({ locale: 'mk' }),
    });
    render(tree as React.ReactElement);
    expect(h.membership).toHaveBeenLastCalledWith(
      expect.objectContaining({ memberId: 'member-1' })
    );
    await expect(h.shell.mock.lastCall?.[0].membership).resolves.toBe(tone);
    expect(h.capture).not.toHaveBeenCalled();
  });

  it('records a failed membership read and keeps the frame without a promise', async () => {
    const failure = new Error('no database');
    h.session.mockResolvedValueOnce({
      user: { id: 'member-1', role: 'member', tenantId: 'tenant-1' },
    });
    h.membership.mockRejectedValueOnce(failure);
    const tree = await DashboardLayout({
      children: null,
      params: Promise.resolve({ locale: 'mk' }),
    });
    render(tree as React.ReactElement);
    await expect(h.shell.mock.lastCall?.[0].membership).resolves.toBe('inactive');
    expect(h.capture).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it.each(['member', 'user'])('renders the unified member shell for %s', async role => {
    h.session.mockResolvedValueOnce({
      user: { id: 'member-1', role, tenantId: 'tenant-1' },
    });
    h.membership.mockResolvedValueOnce({ bucket: 'active', grantsNewCaseAccess: true });
    const tree = await DashboardLayout({
      children: <div data-testid="member-dashboard-ready">Portal slots</div>,
      params: Promise.resolve({ locale: 'mk' }),
    });
    render(tree as React.ReactElement);

    expect(h.session).toHaveBeenCalledTimes(1);
    expect(h.shell).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ role: 'member' }) })
    );
    expect(document.querySelector('[data-testid="dashboard-page-ready"]')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="member-dashboard-ready"]')).toHaveTextContent(
      'Portal slots'
    );
  });

  it('redirects staff away before mounting the member shell', async () => {
    h.session.mockResolvedValueOnce({
      user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
    });
    await expect(
      DashboardLayout({ children: null, params: Promise.resolve({ locale: 'mk' }) })
    ).rejects.toThrow('redirect:/mk/staff');
  });
});
