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
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
// Only Better Auth is replaced: the registrar and the session reader below the page are the real ones.
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/actions/member-import/synthetic-context.server', () => ({
  isSyntheticImportRuntime: mocks.runtime,
}));
vi.mock('@/features/staff/member-import/components/StaffMemberImport', () => ({
  StaffMemberImport: () => null,
}));

import StaffMemberImportRoute from './page';

const open = () => StaffMemberImportRoute({ params: Promise.resolve({ locale: 'mk' }) });
const as = (role: string) =>
  mocks.getSession.mockResolvedValue({ user: { id: 'u', role, tenantId: 'tenant_ks' } });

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
    mocks.getSession.mockResolvedValue(null);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    mocks.getSession.mockResolvedValue({ user: { id: 'u', role: 'staff' } });
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    as('staff');
    mocks.runtime.mockReturnValue(false);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    // The session is read before the runtime check, so a build cannot prerender the 404.
    expect(mocks.getSession).toHaveBeenCalledTimes(3);
  });

  it('does not hide an operational session failure', async () => {
    mocks.getSession.mockRejectedValue(new Error('session store unavailable'));
    await expect(open()).rejects.toThrow('session store unavailable');
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
