import { openPublicHomeRow } from '../fixtures/public-home-rows';
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';

import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

const localeViewports = [
  { locale: 'sq', width: 320, height: 720 },
  { locale: 'en', width: 375, height: 812 },
  { locale: 'sr', width: 390, height: 844 },
  { locale: 'mk', width: 1440, height: 900 },
] as const;

async function withNoJsPage(
  browser: Browser,
  testInfo: TestInfo,
  viewport: { width: number; height: number },
  callback: (page: Page) => Promise<void>
) {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    extraHTTPHeaders: testInfo.project.use.extraHTTPHeaders as Record<string, string> | undefined,
    javaScriptEnabled: false,
    storageState: undefined,
    viewport,
  });

  try {
    await callback(await context.newPage());
  } finally {
    await context.close();
  }
}

async function openFallback(page: Page, testInfo: TestInfo, locale: string) {
  const response = await gotoApp(page, `/${locale}/#free-start-intake`, testInfo, {
    marker: 'landing-page-ready',
  });

  expect(response?.ok()).toBe(true);
}

async function expectServerVisibleFallback(page: Page) {
  const main = page.getByTestId('landing-page-ready');
  const intake = page.getByTestId('free-start-intake-shell');

  await expect(main).toBeVisible();
  await expect(main).toHaveAttribute('data-variant', 'hero_v2');
  await expect(intake).toBeVisible();
  await expect(intake.getByTestId('free-start-category-vehicle')).toBeVisible();
  await expect(intake.getByTestId('free-start-category-injury')).toBeVisible();
  await expect(intake.getByTestId('free-start-category-property')).toBeVisible();

  expect(
    await main.evaluate(element => {
      let current: Element | null = element;
      while (current) {
        const style = getComputedStyle(current);
        if (
          current.hasAttribute('hidden') ||
          style.display === 'none' ||
          style.visibility === 'hidden'
        ) {
          return true;
        }
        current = current.parentElement;
      }
      return false;
    })
  ).toBe(false);
  expect(await page.locator('body').innerText()).not.toHaveLength(0);
  expect(
    await page.locator('html').evaluate(element => element.scrollWidth <= innerWidth + 1)
  ).toBe(true);
}

test.describe('public locale shell without JavaScript', () => {
  test('keeps the direct Free Start fallback visible', async ({ browser }, testInfo) => {
    await withNoJsPage(browser, testInfo, { width: 375, height: 812 }, async page => {
      await openFallback(page, testInfo, 'sq');
      await expectServerVisibleFallback(page);
    });
  });

  test('keeps every approved locale visible across the width matrix', async ({ browser }, info) => {
    for (const { locale, width, height } of localeViewports) {
      await withNoJsPage(browser, info, { width, height }, async page => {
        await openFallback(page, info, locale);
        await expectServerVisibleFallback(page);
      });
    }
  });

  test('keeps the vehicle guidance disclosure link on the ordinary fallback without JavaScript', async ({
    browser,
  }, info) => {
    await withNoJsPage(browser, info, { width: 375, height: 812 }, async page => {
      await gotoApp(page, routes.home('sq'), info, { marker: 'public-entry-hero' });
      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      await page.getByTestId('public-entry-vehicle').click();
      await expect(page).toHaveURL(/#free-start-intake$/);
      await expectServerVisibleFallback(page);
      await expect(page.getByTestId('accident-safety-journey')).toHaveCount(0);
    });
  });

  test('keeps the injury hero link on the ordinary fallback without JavaScript', async ({
    browser,
  }, info) => {
    await withNoJsPage(browser, info, { width: 375, height: 812 }, async page => {
      await gotoApp(page, routes.home('sq'), info, { marker: 'public-entry-hero' });
      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      await page.getByTestId('public-entry-injury').click();
      await expect(page).toHaveURL(/#free-start-intake$/);
      await expectServerVisibleFallback(page);
      await expect(page.getByTestId('injury-safety-journey')).toHaveCount(0);
    });
  });

  test('keeps the property hero link on the ordinary fallback without JavaScript', async ({
    browser,
  }, info) => {
    await withNoJsPage(browser, info, { width: 375, height: 812 }, async page => {
      await gotoApp(page, routes.home('sq'), info, { marker: 'public-entry-hero' });
      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      await page.getByTestId('public-entry-property').click();
      await expect(page).toHaveURL(/#free-start-intake$/);
      await expectServerVisibleFallback(page);
      await expect(page.getByTestId('property-safety-journey')).toHaveCount(0);
    });
  });

  test('opens useful static flight guidance without JavaScript or a flight intake', async ({
    browser,
  }, info) => {
    await withNoJsPage(browser, info, { width: 320, height: 720 }, async page => {
      await gotoApp(page, routes.home('sq'), info, { marker: 'public-entry-hero' });
      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      await page.getByTestId('public-entry-flight').click();
      await expect(page).toHaveURL(/#flight-guidance$/);
      const guidance = page.locator('#flight-guidance');
      await expect(
        guidance.getByRole('heading', { name: /Ndihmë për problem me fluturimin/i })
      ).toBeVisible();
      await expect(guidance).toContainText('referencën PIR');
      await expect(guidance).toContainText('nuk hap rast fluturimi');
      await expect(page.getByTestId('flight-disruption-journey')).toHaveCount(0);
      expect(
        await page.locator('html').evaluate(element => element.scrollWidth <= innerWidth + 1)
      ).toBe(true);
    });
  });
});

test('business membership returns native validation without duplicating the form', async ({
  browser,
}, testInfo) => {
  await withNoJsPage(browser, testInfo, { width: 1280, height: 800 }, async page => {
    await gotoApp(page, `/${routes.getLocale(testInfo)}/business-membership`, testInfo, {
      marker: 'business-membership-page-ready',
    });
    const form = page.getByTestId('business-lead-form').locator('form');
    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="_idempotencyKey"]')).toHaveValue(/\S+/);
    await expect(form.locator('button[type="submit"]')).toBeEnabled();
    // Invalid input exercises native action state without creating a lead.
    await form.locator('button[type="submit"]').click();
    await expect(page.locator('#business-lead-firstName-error')).toBeVisible();
    await expect(form.locator('[aria-invalid="true"]')).toHaveCount(7);
    await expect(form).toHaveCount(1);
    await expect(form).toBeVisible();
  });
});
