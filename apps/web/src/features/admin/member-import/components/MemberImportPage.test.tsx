import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/components/membership/member-import-head', () => ({ MemberImportHead: () => null }));
vi.mock('./MemberImportPreview', () => ({ MemberImportPreview: () => null }));

import { MemberImportPage } from './MemberImportPage';

const asRole = (role: string) => ({ session: { user: { role } }, authority: {} });

describe('MemberImportPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['agent', 'staff', 'member', 'branch_manager', 'super_admin'])(
    'answers 404 for %s',
    async role => {
      mocks.authorize.mockResolvedValue(asRole(role));
      await expect(MemberImportPage({ locale: 'en' })).rejects.toThrow('NEXT_NOT_FOUND');
    }
  );

  it('answers 404 without a session', async () => {
    mocks.authorize.mockResolvedValue(null);
    await expect(MemberImportPage({ locale: 'en' })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('answers 404 for an admin whose session has no tenant', async () => {
    mocks.authorize.mockRejectedValue(
      Object.assign(new Error('no tenant'), { name: 'MissingTenantError' })
    );
    await expect(MemberImportPage({ locale: 'en' })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('does not hide an unexpected failure as a 404', async () => {
    mocks.authorize.mockRejectedValue(new Error('database down'));
    await expect(MemberImportPage({ locale: 'en' })).rejects.toThrow('database down');
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it.each(['admin', 'tenant_admin'])('renders for %s', async role => {
    mocks.authorize.mockResolvedValue(asRole(role));
    const view = await MemberImportPage({ locale: 'en' });
    expect(view.props['data-testid']).toBe('member-import-page');
    expect(view.props['data-wp18-theme']).toBe('admin');
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
