import {
  navigationMocks,
  navigationState,
  rbacMocks,
} from './admin-user-roles-panel.mocks.test-support';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AdminUserRolesPanel } from './admin-user-roles-panel';
import { translationFns } from './admin-user-roles-panel.test-support';

describe('AdminUserRolesPanel', () => {
  it('passes tenantId into listBranches and listUserRoles', async () => {
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    await waitFor(() => {
      expect(rbacMocks.listBranches).toHaveBeenCalled();
      expect(rbacMocks.listUserRoles).toHaveBeenCalled();
    });

    expect(screen.getByTestId('role-select-trigger')).toHaveAccessibleName(
      translationFns.en('role_label')
    );
    expect(screen.getByTestId('branch-select-trigger')).toHaveAccessibleName(
      translationFns.en('branch_label')
    );
    expect(
      screen.getByRole('textbox', { name: translationFns.en('new_branch_name') })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('textbox', { name: translationFns.en('new_branch_code') })
    ).toBeInTheDocument();

    expect(rbacMocks.listBranches).toHaveBeenCalledWith({
      tenantId: 'tenant_xk',
      includeInactive: true,
    });
    expect(rbacMocks.listUserRoles).toHaveBeenCalledWith({
      tenantId: 'tenant_xk',
      userId: 'user-1',
    });
  });

  it('grants role, refreshes data, and calls router.refresh', async () => {
    rbacMocks.listUserRoles
      .mockResolvedValueOnce({ success: true, data: [] })
      .mockResolvedValueOnce({
        success: true,
        data: [{ id: 'role-1', role: 'member', branchId: null }],
      })
      .mockResolvedValueOnce({
        success: true,
        data: [{ id: 'role-1', role: 'member', branchId: null }],
      });

    const rendered = render(
      <AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />
    );

    await waitFor(() => {
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(1);
    });

    const grantButton = screen.getByRole('button', { name: 'Grant role' });
    await waitFor(() => {
      expect(grantButton).toBeEnabled();
    });
    fireEvent.click(grantButton);

    await waitFor(() => {
      expect(rbacMocks.grantUserRole).toHaveBeenCalledWith({
        tenantId: 'tenant_xk',
        userId: 'user-1',
        role: 'member',
        branchId: undefined,
        locale: 'en',
      });
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(2);
      expect(navigationMocks.refresh).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    });

    rendered.unmount();
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);
    await waitFor(() => {
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(3);
      expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    });
  });

  it('explains a branch membership conflict in the operator locale', async () => {
    const { toast } = await import('sonner');
    rbacMocks.grantUserRole.mockResolvedValue({
      success: false,
      error: 'Role grants must stay in the user branch',
      code: 'BRANCH_MEMBERSHIP_CONFLICT',
    } as never);
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    const grantButton = screen.getByRole('button', { name: 'Grant role' });
    await waitFor(() => expect(grantButton).toBeEnabled());
    fireEvent.click(grantButton);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        translationFns.en('toasts.branch_membership_conflict')
      );
    });
    expect(translationFns.en('toasts.branch_membership_conflict')).toMatch(
      /one branch.*current branch/
    );
    expect(navigationMocks.refresh).not.toHaveBeenCalled();
  });

  it('shows remove action, revokes role, and removal sticks after refresh', async () => {
    rbacMocks.listUserRoles
      .mockResolvedValueOnce({
        success: true,
        data: [{ id: 'role-1', role: 'agent', branchId: null }],
      })
      .mockResolvedValueOnce({ success: true, data: [] })
      .mockResolvedValueOnce({ success: true, data: [] });

    const rendered = render(
      <AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />
    );

    const removeButton = await screen.findByRole('button', { name: 'Remove' });
    fireEvent.click(removeButton);

    await waitFor(() => {
      expect(rbacMocks.revokeUserRole).toHaveBeenCalledWith({
        tenantId: 'tenant_xk',
        userId: 'user-1',
        role: 'agent',
        branchId: undefined,
        locale: 'en',
      });
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(2);
      expect(navigationMocks.refresh).toHaveBeenCalledTimes(1);
      expect(screen.getByText('No roles assigned')).toBeInTheDocument();
    });

    rendered.unmount();
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    await waitFor(() => {
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(3);
      expect(screen.getByText('No roles assigned')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    });
  });

  it.each([
    { label: 'a user without roles', existing: [] },
    {
      label: 'a user who already holds a tenant-wide agent role',
      existing: [{ id: 'role-legacy', role: 'agent', branchId: null }],
    },
  ])('offers agents no tenant-wide grant for $label', async ({ existing }) => {
    rbacMocks.listUserRoles.mockResolvedValue({ success: true, data: existing });
    rbacMocks.listBranches.mockResolvedValue({
      success: true,
      data: [{ id: 'ks_branch_a', name: 'KS Branch A', code: 'KS-A' }],
    } as never);
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    await waitFor(() => {
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTestId('role-select-trigger'));
    fireEvent.click(screen.getByTestId('role-option-agent'));

    const grantButton = screen.getByRole('button', { name: 'Grant role' });
    expect(grantButton).toBeDisabled();
    fireEvent.click(grantButton);

    await waitFor(() => {
      expect(rbacMocks.grantUserRole).not.toHaveBeenCalled();
    });
    fireEvent.click(screen.getByTestId('branch-select-trigger'));
    expect(screen.getByTestId('branch-option-ks_branch_a')).toBeInTheDocument();
    expect(screen.queryByTestId('branch-option-__tenant__')).not.toBeInTheDocument();
  });

  it('names the branch of every role, so Remove ends the role that is shown', async () => {
    rbacMocks.listBranches.mockResolvedValue({
      success: true,
      data: [{ id: 'closed', name: 'Closed Branch', code: 'OLD', isActive: false }],
    } as never);
    rbacMocks.listUserRoles.mockResolvedValue({
      success: true,
      data: [
        { id: 'role-1', role: 'staff', branchId: 'closed' },
        { id: 'role-2', role: 'staff', branchId: 'not-loaded' },
        { id: 'role-3', role: 'staff', branchId: null },
      ],
    });
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    for (const [label, branchId] of [
      ['Closed Branch (OLD)', 'closed'],
      ['(t-loaded)', 'not-loaded'],
      ['Tenant-wide', undefined],
    ] as const) {
      const row = await screen.findByRole('row', { name: new RegExp(label.replace(/[()]/g, '.')) });
      const remove = within(row).getByRole('button', { name: 'Remove' });
      await waitFor(() => expect(remove).toBeEnabled());
      fireEvent.click(remove);
      await waitFor(() => {
        expect(rbacMocks.revokeUserRole).toHaveBeenLastCalledWith(
          expect.objectContaining({ role: 'staff', branchId })
        );
      });
    }

    // A closed branch is named in the list but is not offered for a new role.
    fireEvent.click(screen.getByTestId('branch-select-trigger'));
    expect(screen.queryByTestId('branch-option-closed')).not.toBeInTheDocument();
  });

  it.each(['en', 'mk'] as const)(
    'keeps a branch named like the tenant-wide label apart from the tenant-wide role (%s)',
    async locale => {
      navigationState.locale = locale;
      const tenantWide = translationFns[locale]('tenant_wide');
      const id = '0b8e6c1a-2f4d-4a7e-9c3b-5d1f7a9e2c64';
      rbacMocks.listBranches.mockResolvedValue({
        success: true,
        data: [{ id, name: tenantWide, code: null, isActive: false }],
      } as never);
      rbacMocks.listUserRoles.mockResolvedValue({
        success: true,
        data: [
          { id: 'role-1', role: 'staff', branchId: id },
          { id: 'role-2', role: 'staff', branchId: null },
        ],
      });
      render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

      const table = screen.getByTestId('user-roles-table');
      const remove = translationFns[locale]('remove');
      await within(table).findAllByRole('button', { name: remove });
      for (const [label, branchId] of [
        [`${tenantWide} (7a9e2c64)`, id],
        [tenantWide, undefined],
      ] as const) {
        const row = within(table).getByRole('cell', { name: label }).closest('tr')!;
        const button = within(row).getByRole('button', { name: remove });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
        await waitFor(() => {
          expect(rbacMocks.revokeUserRole).toHaveBeenLastCalledWith(
            expect.objectContaining({ role: 'staff', branchId })
          );
        });
      }
    }
  );

  it.each(['', '__tenant__'])(
    'tells the tenant-wide scope by type, not by the branch id "%s"',
    async id => {
      rbacMocks.listBranches.mockResolvedValue({
        success: true,
        data: [{ id, name: 'West', code: 'W' }],
      } as never);
      rbacMocks.listUserRoles.mockResolvedValue({
        success: true,
        data: [
          { id: 'role-1', role: 'staff', branchId: id },
          { id: 'role-2', role: 'staff', branchId: null },
        ],
      });
      render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

      const table = screen.getByTestId('user-roles-table');
      await within(table).findAllByRole('button', { name: 'Remove' });
      for (const [label, branchId] of [
        ['West (W)', id],
        ['Tenant-wide', undefined],
      ] as const) {
        const row = within(table).getByRole('cell', { name: label }).closest('tr')!;
        const button = within(row).getByRole('button', { name: 'Remove' });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
        await waitFor(() => {
          expect(rbacMocks.revokeUserRole).toHaveBeenLastCalledWith(
            expect.objectContaining({ branchId })
          );
        });
      }

      const grantButton = screen.getByRole('button', { name: 'Grant role' });
      for (const [label, branchId] of [
        ['West (W)', id],
        ['Tenant-wide', undefined],
      ] as const) {
        fireEvent.click(screen.getByTestId('branch-select-trigger'));
        fireEvent.click(screen.getByRole('option', { name: label }));
        await waitFor(() => expect(grantButton).toBeEnabled());
        fireEvent.click(grantButton);
        await waitFor(() => {
          expect(rbacMocks.grantUserRole).toHaveBeenLastCalledWith(
            expect.objectContaining({ role: 'member', branchId })
          );
        });
      }
    }
  );

  it('offers supported tenant roles including staff without a custom-role path', async () => {
    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    await waitFor(() => {
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTestId('role-select-trigger'));

    // Contract: staff role must be grantable/revokable for P2.5.
    expect(screen.getByTestId('role-option-staff')).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(6);
    expect(screen.queryByTestId('role-option-custom')).not.toBeInTheDocument();
    expect(rbacMocks.grantUserRole).not.toHaveBeenCalled();
  });

  it('renders Macedonian labels on the mk admin user detail route', async () => {
    navigationState.locale = 'mk';

    render(<AdminUserRolesPanel userId="user-1" tenantId={navigationState.tenantId} />);

    await waitFor(() => {
      expect(rbacMocks.listUserRoles).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('Улоги')).toBeInTheDocument();
    expect(screen.getAllByText('Улога').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Филијала').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Додели улога' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Акции' })).toBeInTheDocument();
  });
});
