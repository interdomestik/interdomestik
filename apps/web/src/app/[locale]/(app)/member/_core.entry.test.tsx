import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getTranslations } from 'next-intl/server';

const h = vi.hoisted(() => ({
  shell: vi.fn(),
  session: vi.fn(() =>
    Promise.resolve({ user: { id: 'agent-1', role: 'agent', tenantId: 'tenant-1' } })
  ),
  required: vi.fn(value => value),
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

vi.mock('next/navigation', () => ({ redirect: h.redirect, notFound: h.notFound }));
vi.mock('next-intl/server', () => ({
  getMessages: h.messages,
  getTranslations: vi.fn(async () => (key: string) => key),
  setRequestLocale: vi.fn(),
}));
vi.mock('next-intl', () => ({ NextIntlClientProvider: h.pass }));
vi.mock('@/lib/auth.server', () => ({ getCachedSession: h.session }));
vi.mock('@/components/shell/session', () => ({
  getSessionSafe: h.session,
  requireSessionOrRedirect: h.required,
}));
vi.mock('@/i18n/routing', () => ({ Link: h.pass, redirect: h.redirect }));
vi.mock('@/components/dashboard/claims/claims-filters', () => ({ ClaimsFilters: () => null }));
vi.mock('./claims/new-case-entry.server', () => ({
  resolveMemberNewCaseEntry: vi.fn(() =>
    Promise.resolve({ href: '/member/claims/new', kind: 'case' })
  ),
}));
vi.mock('@/components/dashboard/claims/member-claims-table', () => ({
  MemberClaimsTable: () => null,
}));
vi.mock('@/components/shell/navigation-feedback', () => ({ NavigationFeedback: h.pass }));
vi.mock('@/i18n/messages', () => ({ APP_NAMESPACES: [], pickMessages: h.pick }));
vi.mock('@/components/shell/member-role-shell', () => ({
  MemberRoleShell: ({ children, ...props }: { children: React.ReactNode }) => {
    h.shell(props);
    return children;
  },
}));
vi.mock('@interdomestik/ui', () => ({ Button: h.pass }));

import DashboardLayout from './_core.entry';
import ClaimsPage from './claims/_core.entry';

describe('MemberDashboard layout role handling', () => {
  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    h.session.mockResolvedValueOnce({
      user: { id: 'fixture-member', role: 'member', tenantId: 'tenant_mk' },
    });
    const tree = await ClaimsPage({ params: Promise.resolve({ locale: 'en' }) });
    expect(tree?.props).toMatchObject({
      refusal: { ok: false, failure: { code: 'acceptance_required' } },
    });
    expect(getTranslations).not.toHaveBeenCalled();
  });

  it('gives claims titles the mobile side gutter without doubling desktop padding', async () => {
    const { container } = render(await ClaimsPage({ params: Promise.resolve({ locale: 'sq' }) }));
    expect(container.querySelector('h2')?.parentElement?.parentElement).toHaveClass(
      'px-4',
      'md:px-0'
    );
  });

  it('gives document titles the same responsive side gutter', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'documents/_core.entry.tsx'), 'utf8');
    expect(source).toMatch(/<div className="px-4 md:px-0">\s*<h2/u);
  });
  it('gives the claims filters, phone cards and result count the same gutter', async () => {
    const { getByTestId } = render(await ClaimsPage({ params: Promise.resolve({ locale: 'sq' }) }));
    expect(getByTestId('member-claims-body')).toHaveClass('px-4', 'md:px-0');
    // Status chips reach 44px on phones from the wrapper, so the guarded filter unit stays unchanged.
    expect(getByTestId('member-claims-filters-targets')).toHaveClass(
      '[&_button]:min-h-11',
      '[&_button]:min-w-11',
      'sm:[&_button]:min-h-0',
      'sm:[&_button]:min-w-0'
    );
  });

  it('gives document claim cards and the empty state the same responsive gutter', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'documents/_core.entry.tsx'), 'utf8');
    expect(source).toMatch(/<div className="space-y-4 px-4 md:px-0">\s*\{userClaims\.map/u);
    expect(source).toContain(
      '<Card className="mx-4 md:mx-0" data-testid="member-documents-empty-state">'
    );
    expect(source).toContain('min-h-11 max-w-full whitespace-normal sm:min-h-9');
  });

  it.each(['en', 'sq', 'mk', 'sr', 'de'])('loads claims in %s', async locale => {
    const page = render(await ClaimsPage({ params: Promise.resolve({ locale }) }));

    expect(getTranslations).toHaveBeenCalledTimes(2);
    expect(getTranslations).toHaveBeenNthCalledWith(1, { locale, namespace: 'claims' });
    expect(getTranslations).toHaveBeenNthCalledWith(2, { locale, namespace: 'dashboard.portal' });
    expect(page.getByTestId('page-title')).toHaveTextContent('regions.case.label');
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

  it.each(['member', 'user'])('renders the unified member shell for %s', async role => {
    h.session.mockResolvedValueOnce({
      user: { id: 'member-1', role, tenantId: 'tenant-1' },
    });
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
