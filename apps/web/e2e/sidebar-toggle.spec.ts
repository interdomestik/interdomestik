import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Sidebar Toggle', () => {
  test('should toggle sidebar expand/collapse state', async ({
    adminPage: page,
    isMobile,
  }, testInfo) => {
    test.skip(isMobile, 'Sidebar toggle is desktop-only in responsive layout.');
    await gotoApp(page, routes.admin(testInfo), testInfo, { marker: 'admin-page-ready' });

    const sidebar = page.locator('div[data-collapsible="icon"]').filter({ visible: true });
    const trigger = page.locator('button[data-sidebar="trigger"]').filter({ visible: true });
    const before = await sidebar.getAttribute('data-state');
    expect(['expanded', 'collapsed']).toContain(before);
    const toggled = before === 'expanded' ? 'collapsed' : 'expanded';

    const width = async () => (await sidebar.locator('> div').first().boundingBox())?.width ?? 0;
    const startWidth = await width();
    await trigger.click();
    await expect(sidebar).toHaveAttribute('data-state', toggled);
    // The state is only a label unless the rail also changes its width.
    await expect
      .poll(async () => Math.sign((await width()) - startWidth))
      .toBe(toggled === 'expanded' ? 1 : -1);

    await trigger.click();
    await expect(sidebar).toHaveAttribute('data-state', before!);
    await expect.poll(width).toBe(startWidth);
  });
});
