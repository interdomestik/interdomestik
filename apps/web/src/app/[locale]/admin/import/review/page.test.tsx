import { render, screen, within } from '@testing-library/react';
import {
  importPageParams,
  installImportPageMocks,
  leaveSyntheticRuntime,
  pageMocks as mocks,
  signInAs,
  signInOutsideImportRegistry,
  tenantlessSession,
} from '@/components/membership/member-import-page.test-support';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/admin/member-import/components/MemberImportReview', () => ({
  MemberImportReview: ({
    head,
    foot,
    expected,
  }: Record<'head' | 'foot', React.ReactNode> & { expected: string }) => (
    <div data-testid="member-import-review" data-viewer={expected}>
      {head}
      {foot}
    </div>
  ),
}));
vi.mock('@/server/auth/effective-portal-access', () => ({
  hasEffectivePortalAccess: vi.fn().mockResolvedValue(true),
}));

import AdminMemberImportReviewRoute from './page';
import { resolveAdminNavigationCapabilities } from '@/features/admin/access/admin-navigation-capabilities.server';

const open = () => AdminMemberImportReviewRoute(importPageParams());

describe('AdminMemberImportReviewRoute', () => {
  installImportPageMocks();
  beforeEach(() => vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-account-tab-key'));
  afterEach(() => vi.unstubAllEnvs());

  it('renders for a primary tenant_admin in the synthetic runtime', async () => {
    const user = { id: 'u', role: 'tenant_admin', tenantId: 'tenant_ks' };
    mocks.getSession.mockResolvedValue({ user });
    render(await open());
    expect(mocks.setRequestLocale).toHaveBeenCalledWith('mk');
    // Its own marker and the one switch of the WP-18 theme; the admin layout adds its area marker.
    const page = screen.getByTestId('member-import-review-page');
    expect(page).toHaveAttribute('data-wp18-theme', 'review');
    expect(within(page).getByTestId('member-import-review')).toHaveAttribute(
      'data-viewer',
      accountTabViewer(user)
    );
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
      signInAs(role);
      await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    }
  );

  it('answers 404 without a session, without a tenant and in every other runtime', async () => {
    mocks.getSession.mockResolvedValue(null);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    tenantlessSession('tenant_admin');
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    leaveSyntheticRuntime('tenant_admin');
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    // The session is read before the runtime check, so a build cannot prerender the 404.
    expect(mocks.getSession).toHaveBeenCalledTimes(3);
  });

  it('does not hide an operational session failure', async () => {
    mocks.getSession.mockRejectedValue(new Error('session store unavailable'));
    await expect(open()).rejects.toThrow('session store unavailable');
  });

  it('gives a valid tenant admin of an unregistered tenant neither a link nor a page', async () => {
    const session = signInOutsideImportRegistry('tenant_admin');
    const navigation = await resolveAdminNavigationCapabilities(session);
    expect(navigation.canReviewMemberImports).toBeUndefined();
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
