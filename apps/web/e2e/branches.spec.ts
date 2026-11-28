import { BranchesApi } from './api/branches.api';
import { expect, test } from './fixtures/auth.fixture';
import { getTenantFromTestInfo } from './fixtures/auth.project';
import { getUserForTenant } from './fixtures/auth-users';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Branch Management', () => {
  test('Admin can CRUD branches', async ({ adminPage: page }, testInfo) => {
    const { tenantId } = getUserForTenant('admin', getTenantFromTestInfo(testInfo));
    if (!tenantId) throw new Error('Tenant ID not found for admin user');

    const branchName = `Test Branch ${testInfo.project.name} CRUD`;
    const branchCode = `TB-${testInfo.project.name}-CRUD`;

    const screen = page.getByTestId('role-shell').getByTestId('branches-screen');
    const card = screen.getByTestId(`branch-card-${branchCode}`);
    await gotoApp(page, routes.adminBranches(testInfo), testInfo);
    await expect(screen).toBeVisible();
    const api = new BranchesApi(page.request, new URL(page.url()).origin);
    await api.cleanup(branchCode);

    await api.createBranch({ name: branchName, code: branchCode, tenantId });
    await page.reload();
    await expect(card.getByRole('heading', { name: branchName, exact: true })).toBeVisible();

    const updatedName = `${branchName} Updated`;
    await api.updateBranch(branchCode, updatedName);
    await page.reload();
    await expect(card.getByRole('heading', { name: updatedName, exact: true })).toBeVisible();

    // The disposable fixture writer deletes the row.
    await api.deleteBranch(branchCode);
    await page.reload();
    await expect(screen).toBeVisible();
    await expect(card).toHaveCount(0);
  });
});
