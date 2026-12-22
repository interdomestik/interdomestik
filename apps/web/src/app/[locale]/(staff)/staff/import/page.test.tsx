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
    const page = await open();
    expect(mocks.setRequestLocale).toHaveBeenCalledWith('mk');
    expect(page.props['data-testid']).toBe('staff-member-import-page');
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
