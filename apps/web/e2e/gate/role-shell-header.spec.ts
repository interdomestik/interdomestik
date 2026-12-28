import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { initializeConsent } from '../utils/consent';
import { gotoApp } from '../utils/navigation';
import { activateRootFontScale, expectReflow } from './staff-case-workspace-presentation';

async function expectMobileHeader(page: Page) {
  const header = page.locator('[data-role-shell-header]').filter({ visible: true });
  const search = header.locator('button[aria-keyshortcuts]');
  const bell = header.getByTestId('notification-center-trigger');
  const baseline = await page.evaluate(() =>
    Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  );
  const triggers = [
    ['search', search],
    ['bell', bell],
  ] as const;

  for (const scale of [100, 200]) {
    if (scale === 200) await activateRootFontScale(page, baseline);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(header).toHaveCount(1);
      for (const [name, trigger] of triggers) {
        await expect(trigger).toBeVisible();
        const bounds = await trigger.boundingBox();
        if (!bounds) throw new Error(`Missing header ${name} at ${width}px and ${scale}% text`);
        const context = `header ${name} at ${width}px and ${scale}% text`;
        expect(bounds.width, context).toBeGreaterThanOrEqual(44);
        expect(bounds.height, context).toBeGreaterThanOrEqual(44);
        expect(bounds.x, context).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width, context).toBeLessThanOrEqual(width);
      }
      await expectReflow(page);
    }
  }
}

test('agent header search and bell fit at 320 px with enlarged text', async ({
  agentPage,
}, info) => {
  await initializeConsent(agentPage);
  await gotoApp(agentPage, routes.agentLeads(info), info, { marker: 'agent-leads-pro' });
  await expectMobileHeader(agentPage);
});

test('staff header search and bell fit at 320 px with enlarged text', async ({
  staffPage,
}, info) => {
  await initializeConsent(staffPage);
  await gotoApp(staffPage, routes.staffClaims(info), info, { marker: 'staff-page-ready' });
  await expectMobileHeader(staffPage);
});
