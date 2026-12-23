import {
  navigationMocks,
  navigationState,
  rbacMocks,
} from './admin-user-roles-panel.mocks.test-support';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';
import { AdminUserRolesPanel } from './admin-user-roles-panel';
import { translationFns } from './admin-user-roles-panel.test-support';

describe('AdminUserRolesPanel denials', () => {
  it('reports a denied grant without refreshing the profile or announcing success', async () => {
    const denial = { success: false, code: 'FORBIDDEN', error: 'Forbidden' };
    rbacMocks.grantUserRole.mockResolvedValueOnce(denial);
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    const grant = screen.getByRole('button', { name: translationFns.en('grant_role') });
    await waitFor(() => expect(grant).toBeEnabled());
    fireEvent.click(grant);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Forbidden'));
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigationMocks.refresh).not.toHaveBeenCalled();
  });

  it('disables role actions and skips role mutations when tenantId is missing', async () => {
    navigationState.tenantId = null;

    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    expect(
      screen.getByText('Missing tenant context. Reopen this profile from the tenant user list.')
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(rbacMocks.listBranches).not.toHaveBeenCalled();
      expect(rbacMocks.listUserRoles).not.toHaveBeenCalled();
    });

    const grantButton = screen.getByRole('button', { name: 'Grant role' });
    expect(grantButton).toBeDisabled();
    fireEvent.click(grantButton);

    await waitFor(() => {
      expect(rbacMocks.grantUserRole).not.toHaveBeenCalled();
      expect(rbacMocks.revokeUserRole).not.toHaveBeenCalled();
    });
  });
});
