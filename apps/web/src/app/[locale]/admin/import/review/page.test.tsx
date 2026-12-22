import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  authorize: vi.fn(),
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
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/actions/member-import/synthetic-context.server', () => ({
  isSyntheticImportRuntime: mocks.runtime,
}));
vi.mock('@/features/admin/member-import/components/MemberImportReview', () => ({
  MemberImportReview: () => null,
}));

import AdminMemberImportReviewRoute from './page';

const open = () => AdminMemberImportReviewRoute({ params: Promise.resolve({ locale: 'mk' }) });
const as = (role: string) =>
  mocks.authorize.mockResolvedValue({ session: { user: { id: 'u', role } }, authority: {} });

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
  });

  it.each(['member', 'agent', 'staff', 'branch_manager', 'admin', 'super_admin'])(
    'answers 404 for %s',
    async role => {
      as(role);
      await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    }
  );

  it('answers 404 without a session, without a tenant and in every other runtime', async () => {
    mocks.authorize.mockResolvedValue(null);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    mocks.authorize.mockRejectedValue(
      Object.assign(new Error('missing'), { name: 'MissingTenantError' })
    );
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    as('tenant_admin');
    mocks.runtime.mockReturnValue(false);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    // The session is read before the runtime check, so a build cannot prerender the 404.
    expect(mocks.authorize).toHaveBeenCalledTimes(3);
  });

  it('does not hide an operational session failure', async () => {
    mocks.authorize.mockRejectedValue(new Error('session store unavailable'));
    await expect(open()).rejects.toThrow('session store unavailable');
  });
});
