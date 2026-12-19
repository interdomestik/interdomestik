import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/components/admin/admin-page-header', () => ({ AdminPageHeader: () => null }));
vi.mock('./MemberImportPreview', () => ({ MemberImportPreview: () => null }));

import { MemberImportPage } from './MemberImportPage';

describe('MemberImportPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    null,
    { user: { role: 'agent' } },
    { user: { role: 'staff' } },
    { user: { role: 'member' } },
    { user: { role: 'branch_manager' } },
    { user: { role: 'super_admin' } },
  ])('answers 404 for %j', async session => {
    mocks.getSession.mockResolvedValue(session);
    await expect(MemberImportPage({ locale: 'en' })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it.each(['admin', 'tenant_admin'])('renders for %s', async role => {
    mocks.getSession.mockResolvedValue({ user: { role } });
    const view = await MemberImportPage({ locale: 'en' });
    expect(view.props['data-testid']).toBe('member-import-page');
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
