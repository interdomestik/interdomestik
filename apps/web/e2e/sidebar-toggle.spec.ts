import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

// The side bar and its toggle are gone (design standard 1.0, section 4). What the toggle gave a
// person stays under test: one control opens the rest of the menu, says so, and closes it again.
test.describe('Menu control', () => {
  test('opens and closes the rest of the menu and says which', async ({
    adminPage: page,
  }, testInfo) => {
    // The row is the computer's; the phone's sheet is in the gate specs.
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoApp(page, routes.admin(testInfo), testInfo, { marker: 'admin-page-ready' });
    await expect(page.locator('button[data-sidebar="trigger"]')).toHaveCount(0);

    const row = page.getByTestId('admin-top-navigation');
    const more = row.locator('button[aria-haspopup="menu"]');
    const menu = page.getByRole('menu');
    await expect(row.getByRole('link')).toHaveCount(4);
    await expect(more).toHaveAttribute('data-state', 'closed');

    await expect(async () => {
      await more.click();
      await expect(menu).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.locator('a[href$="/admin/branches"]')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
    await expect(page.locator('[data-role-shell-header]')).toContainText('Interdomestik');
    await expect(
      page.locator('[data-role-shell-header]').getByTestId('sidebar-user-menu-button')
    ).toBeVisible();
  });
});
