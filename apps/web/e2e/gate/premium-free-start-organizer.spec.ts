import { openPublicHomeRow } from '../fixtures/public-home-rows';
import { expectNoOverflow, expectReadableControls } from '../fixtures/public-intake-arrival';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import { routes, type Locale } from '../routes';
import { withAnonymousPage } from '../utils/anonymous-context';
import { gotoApp } from '../utils/navigation';

const localeMatrix = [
  { locale: 'sq', heading: /Mblidhni faktet kryesore/i, width: 360 },
  { locale: 'en', heading: /Gather the key facts/i, width: 375 },
  { locale: 'sr', heading: /Sakupite ključne činjenice/i, width: 390 },
  { locale: 'mk', heading: /Соберете ги клучните факти/i, width: 430 },
] as const;

async function openOrganizer(page: Page, info: TestInfo, locale: Locale) {
  await gotoApp(page, routes.freeStart(locale), info, { marker: 'free-start-intake-shell' });
  const organizer = page.getByTestId('premium-free-start-organizer');
  await expect(organizer).toBeVisible();
  return organizer;
}

test.describe('premium Free Start organizer', () => {
  test('keeps the direct fallback readable in every canonical locale', async ({
    browser,
  }, info) => {
    await withAnonymousPage(browser, info, async page => {
      for (const entry of localeMatrix) {
        await page.setViewportSize({ width: entry.width, height: 844 });
        const organizer = await openOrganizer(page, info, entry.locale);
        await expect(organizer.getByRole('heading', { name: entry.heading })).toBeVisible();
        await expect(organizer).toHaveAttribute('data-save-behavior', 'explicit-only');
        await expect(organizer.getByTestId('free-start-trust-boundary')).toBeVisible();
        const anchorTarget = page.getByTestId('free-start-intake-shell');
        await anchorTarget.evaluate(element => element.scrollIntoView({ block: 'start' }));
        expect((await anchorTarget.boundingBox())?.y).toBeGreaterThanOrEqual(72);
        await expectNoOverflow(page.locator('html'));
        await expectNoOverflow(organizer);

        await expectReadableControls(organizer);
      }
    });
  });

  test('opens the property facts from one public selection without asking for category', async ({
    browser,
  }, info) => {
    await withAnonymousPage(browser, info, async page => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoApp(page, routes.home('sq'), info, { marker: 'public-entry-hero' });
      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      const propertyAction = page.getByTestId('public-entry-property');
      const organizer = page.getByTestId('premium-free-start-organizer');
      const advice = organizer.getByTestId('free-start-urgent-advice');
      await expect(async () => {
        await propertyAction.click();
        await expect(advice).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 10_000 });

      await expect(organizer.getByText('Po vazhdoni për:')).toBeVisible();
      await expect(organizer.getByTestId('free-start-category-property')).toHaveCount(0);
      await expect(organizer.getByLabel('Përmbledhje e shkurtër')).toBeVisible();
      await organizer.getByTestId('free-start-next-question').click();
      await expect(organizer.getByLabel('Çfarë ndodhi?')).toBeVisible();
      await expect(advice).toHaveAttribute('data-category', 'property');
    });
  });

  test('reflows at 200 percent zoom with expanded text spacing', async ({ browser }, info) => {
    await withAnonymousPage(browser, info, async page => {
      await page.setViewportSize({ width: 768, height: 900 });
      const organizer = await openOrganizer(page, info, 'sq');
      await page.locator('html').evaluate(element => {
        element.style.zoom = '2';
        element.style.letterSpacing = '0.12em';
        element.style.wordSpacing = '0.16em';
        element.style.lineHeight = '1.5';
      });
      await expect(
        organizer.getByRole('heading', { name: /Mblidhni faktet kryesore/i })
      ).toBeVisible();
      await expectNoOverflow(organizer);
    });
  });

  test('keeps the category fallback visible without JavaScript', async ({ browser }, info) => {
    const context = await browser.newContext({
      baseURL: info.project.use.baseURL,
      extraHTTPHeaders: info.project.use.extraHTTPHeaders,
      javaScriptEnabled: false,
    });
    const page = await context.newPage();
    try {
      const organizer = await openOrganizer(page, info, 'sq');
      await expect(organizer.getByTestId('free-start-category-vehicle')).toBeVisible();
      await expect(organizer.getByTestId('free-start-category-property')).toBeVisible();
      await expect(organizer.getByTestId('free-start-category-injury')).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
