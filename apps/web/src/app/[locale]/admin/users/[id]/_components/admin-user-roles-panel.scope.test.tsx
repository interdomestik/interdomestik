import { navigationState, rbacMocks } from './admin-user-roles-panel.mocks.test-support';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AdminUserRolesPanel } from './admin-user-roles-panel';
import { translationFns } from './admin-user-roles-panel.test-support';

describe('AdminUserRolesPanel tenant-wide scope', () => {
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
});
