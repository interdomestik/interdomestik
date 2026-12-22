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
vi.mock('@/features/staff/member-import/components/StaffMemberImport', () => ({
  StaffMemberImport: () => null,
}));

import StaffMemberImportRoute from './page';

const open = () => StaffMemberImportRoute({ params: Promise.resolve({ locale: 'mk' }) });
const as = (role: string) =>
  mocks.authorize.mockResolvedValue({ session: { user: { id: 'u', role } }, authority: {} });

describe('StaffMemberImportRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runtime.mockReturnValue(true);
  });

  it('renders for primary staff in the synthetic runtime', async () => {
    as('staff');
    render(await open());
    expect(mocks.setRequestLocale).toHaveBeenCalledWith('mk');
    // The area's readiness marker, its own marker, and the one switch of the WP-18 theme.
    const ready = screen.getByTestId('staff-page-ready');
    expect(ready).toHaveAttribute('data-wp18-theme', 'staff');
    const page = within(ready).getByTestId('staff-member-import-page');
    expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent('title');
    const back = within(page).getByRole('link', { name: 'backToPortal' });
    expect(back).toHaveAttribute('href', '/staff/claims');
  });

  it.each(['member', 'agent', 'branch_manager', 'tenant_admin', 'admin', 'super_admin'])(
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
    as('staff');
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
