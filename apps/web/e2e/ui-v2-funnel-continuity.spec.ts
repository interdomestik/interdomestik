import { expect, test } from '@playwright/test';
import { routes } from './routes';
import { withAnonymousPage } from './utils/anonymous-context';
import { gotoApp } from './utils/navigation';

test.describe('UI_V2 landing funnel continuity', () => {
  test('exposes the experiment marker and hero', async ({ browser }, testInfo) => {
    await withAnonymousPage(browser, testInfo, async page => {
      await gotoApp(page, routes.home(testInfo), testInfo, { marker: 'landing-page-ready' });

      const landing = page.getByTestId('landing-page-ready');
      await expect(landing).toHaveAttribute('data-experiment', 'home-funnel');
      const variant = await landing.getAttribute('data-variant');
      expect(variant === 'hero_v1' || variant === 'hero_v2').toBeTruthy();
      await expect(page.getByTestId('public-entry-hero').filter({ visible: true })).toBeVisible();
    });
  });
});
