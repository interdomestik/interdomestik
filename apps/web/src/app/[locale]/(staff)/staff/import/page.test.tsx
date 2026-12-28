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
vi.mock('@/features/staff/member-import/components/StaffMemberImport', () => ({
  StaffMemberImport: () => null,
}));

import StaffMemberImportRoute from './page';
import { toStaffShellUser } from '@/components/shell/staff-shell-user.server';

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

  it('gives valid staff of an unregistered tenant neither a link nor a page', async () => {
    const user = { id: 'u', role: 'staff', tenantId: 'tenant_al' };
    const session = {
      user,
      session: { id: 'session-al', userId: user.id, expiresAt: new Date(Date.now() + 60_000) },
    };
    mocks.getSession.mockResolvedValue(session);
    await expect(toStaffShellUser(user)).resolves.toMatchObject({ memberImportEntry: false });
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
