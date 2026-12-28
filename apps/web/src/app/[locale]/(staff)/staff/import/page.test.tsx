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

vi.mock('@/features/staff/member-import/components/StaffMemberImport', () => ({
  StaffMemberImport: ({ expected }: { expected: string }) => (
    <div data-testid="staff-member-import" data-viewer={expected} />
  ),
}));

import StaffMemberImportRoute from './page';
import { toStaffShellUser } from '@/components/shell/staff-shell-user.server';

const open = () => StaffMemberImportRoute(importPageParams());

describe('StaffMemberImportRoute', () => {
  installImportPageMocks();
  beforeEach(() => vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-account-tab-key'));
  afterEach(() => vi.unstubAllEnvs());

  it('renders for primary staff in the synthetic runtime', async () => {
    const user = { id: 'u', role: 'staff', tenantId: 'tenant_ks' };
    mocks.getSession.mockResolvedValue({ user });
    render(await open());
    expect(mocks.setRequestLocale).toHaveBeenCalledWith('mk');
    // The area's readiness marker, its own marker, and the one switch of the WP-18 theme.
    const ready = screen.getByTestId('staff-page-ready');
    expect(ready).toHaveAttribute('data-wp18-theme', 'staff');
    const page = within(ready).getByTestId('staff-member-import-page');
    expect(within(page).getByTestId('staff-member-import')).toHaveAttribute(
      'data-viewer',
      accountTabViewer(user)
    );
    expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent('title');
    const back = within(page).getByRole('link', { name: 'backToPortal' });
    expect(back).toHaveAttribute('href', '/staff/claims');
  });

  it.each(['member', 'agent', 'branch_manager', 'tenant_admin', 'admin', 'super_admin'])(
    'answers 404 for %s',
    async role => {
      signInAs(role);
      await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    }
  );

  it('answers 404 without a session, without a tenant and in every other runtime', async () => {
    mocks.getSession.mockResolvedValue(null);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    tenantlessSession('staff');
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    leaveSyntheticRuntime('staff');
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
    const { user } = signInOutsideImportRegistry('staff');
    await expect(toStaffShellUser(user)).resolves.toMatchObject({ memberImportEntry: false });
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
