import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { settledRegion } from './utils/settled-region';

test.describe('Sidebar Toggle', () => {
  test('should toggle sidebar expand/collapse state', async ({ adminPage: page }, testInfo) => {
    await gotoApp(page, routes.admin(testInfo), testInfo, { marker: 'admin-page-ready' });

    const shell = page.getByTestId('role-shell').filter({ visible: true });
    const more = shell.getByTestId('role-shell-bottom-nav').locator('button');
    await page.setViewportSize({ width: 1024, height: 900 });
    await expect(more).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(more).toBeVisible();
    await expect(more).toHaveAttribute('aria-expanded', 'false');

    await more.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(more).toHaveAttribute('aria-expanded', 'false');

    await more.click();
    const branches = routes.adminBranches(testInfo);
    await sheet.locator(`a[href="${branches}"]`).click();
    await expect(page).toHaveURL(url => url.pathname === branches);
    await settledRegion(page, 'branches-screen');
  });
});
