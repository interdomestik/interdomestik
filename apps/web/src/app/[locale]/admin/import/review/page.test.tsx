import { render, screen, within } from '@testing-library/react';
// Load the actual Billing registry during collection, before the route tests' timers start.
import '@interdomestik/domain-membership-billing/member-import/portal';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  getSession: vi.fn(),
  runtime: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next-intl/server', () => ({
  setRequestLocale: mocks.setRequestLocale,
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
// Only Better Auth is replaced: the registrar and the session reader below the page are the real ones.
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/actions/member-import/synthetic-context.server', () => ({
  isSyntheticImportRuntime: mocks.runtime,
}));
vi.mock('@/lib/runtime-environment', () => ({ releaseClass: () => 'local-e2e' }));
vi.mock('@/features/admin/member-import/components/MemberImportReview', () => ({
  MemberImportReview: ({ head, foot }: Record<'head' | 'foot', React.ReactNode>) => (
    <>
      {head}
      {foot}
    </>
  ),
}));
vi.mock('@/server/auth/effective-portal-access', () => ({
  hasEffectivePortalAccess: vi.fn().mockResolvedValue(true),
}));

import AdminMemberImportReviewRoute from './page';
import { resolveAdminNavigationCapabilities } from '@/features/admin/access/admin-navigation-capabilities.server';

const open = () => AdminMemberImportReviewRoute({ params: Promise.resolve({ locale: 'mk' }) });
const as = (role: string) =>
  mocks.getSession.mockResolvedValue({ user: { id: 'u', role, tenantId: 'tenant_ks' } });

describe('AdminMemberImportReviewRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runtime.mockReturnValue(true);
  });

  it('renders for a primary tenant_admin in the synthetic runtime', async () => {
    as('tenant_admin');
    render(await open());
    expect(mocks.setRequestLocale).toHaveBeenCalledWith('mk');
    // Its own marker and the one switch of the WP-18 theme; the admin layout adds its area marker.
    const page = screen.getByTestId('member-import-review-page');
    expect(page).toHaveAttribute('data-wp18-theme', 'review');
    expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent('title');
    const targets = within(page)
      .getAllByRole('link')
      .map(link => link.getAttribute('href'));
    expect(targets).toEqual(['/admin/overview', '/admin/import']);
    // On a phone the separate format check may not push the first list below the screen.
    const formatCheck = within(page).getByRole('link', { name: 'formatCheck' });
    expect(formatCheck.closest('header')).toBeNull();
  });

  it.each(['member', 'agent', 'staff', 'branch_manager', 'admin', 'super_admin'])(
    'answers 404 for %s',
    async role => {
      as(role);
      await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    }
  );

  it('answers 404 without a session, without a tenant and in every other runtime', async () => {
    mocks.getSession.mockResolvedValue(null);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    mocks.getSession.mockResolvedValue({ user: { id: 'u', role: 'tenant_admin' } });
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    as('tenant_admin');
    mocks.runtime.mockReturnValue(false);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    // The session is read before the runtime check, so a build cannot prerender the 404.
    expect(mocks.getSession).toHaveBeenCalledTimes(3);
  });

  it('does not hide an operational session failure', async () => {
    mocks.getSession.mockRejectedValue(new Error('session store unavailable'));
    await expect(open()).rejects.toThrow('session store unavailable');
  });

  it('gives a valid tenant admin of an unregistered tenant neither a link nor a page', async () => {
    const user = { id: 'u', role: 'tenant_admin', tenantId: 'tenant_al' };
    const session = {
      user,
      session: { id: 'session-al', userId: user.id, expiresAt: new Date(Date.now() + 60_000) },
    };
    mocks.getSession.mockResolvedValue(session);
    const navigation = await resolveAdminNavigationCapabilities(session);
    expect(navigation.canReviewMemberImports).toBeUndefined();
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
