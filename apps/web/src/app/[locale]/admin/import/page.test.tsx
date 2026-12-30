import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  authorize: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next-intl/server', () => ({
  setRequestLocale: mocks.setRequestLocale,
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/components/membership/member-import-head', () => ({ MemberImportHead: () => null }));
vi.mock('@/features/admin/member-import/components/MemberImportPreview', () => ({
  MemberImportPreview: () => null,
}));

import AdminMemberImportRoute from './page';

const params = Promise.resolve({ locale: 'sq' });

describe('AdminMemberImportRoute', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sets the locale and renders the page for an admin', async () => {
    mocks.authorize.mockResolvedValue({ session: { user: { role: 'admin' } }, authority: {} });
    const view = await AdminMemberImportRoute({ params });
    expect(mocks.setRequestLocale).toHaveBeenCalledWith('sq');
    expect(view.props).toEqual({ locale: 'sq' });
    const page = await (view.type as (props: { locale: string }) => Promise<React.JSX.Element>)(
      view.props
    );
    expect(page.props['data-testid']).toBe('member-import-page');
  });

  it.each(['agent', 'staff', 'member', 'branch_manager'])(
    'answers 404 through the route for %s',
    async role => {
      mocks.authorize.mockResolvedValue({ session: { user: { role } }, authority: {} });
      const view = await AdminMemberImportRoute({ params });
      await expect(
        (view.type as (props: { locale: string }) => Promise<unknown>)(view.props)
      ).rejects.toThrow('NEXT_NOT_FOUND');
    }
  );
});
