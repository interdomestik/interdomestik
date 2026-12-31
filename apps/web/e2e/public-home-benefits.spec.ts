import { expect, test } from '@playwright/test';
import mkNav from '../src/messages/mk/nav.json';
import sqNav from '../src/messages/sq/nav.json';
import { declineCookies } from './fixtures/cookie-choice';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { runSequentially } from './utils/run-sequentially';

const codes = {
  pilot: ['s06'],
  information: ['s04', 's01', 's02'],
  outside: ['s03', 's05', 's07', 's08', 's09', 's10'],
} as const;

for (const javaScriptEnabled of [true, false]) {
  test(`lists the ten services with their limits (JavaScript ${javaScriptEnabled})`, async ({
    browser,
  }, info) => {
    const locale = routes.getLocale(info) === 'mk' ? 'mk' : 'sq';
    const copy = (locale === 'mk' ? mkNav : sqNav).nav.publicHome.benefits;
    const context = await browser.newContext({
      baseURL: info.project.use.baseURL,
      extraHTTPHeaders: info.project.use.extraHTTPHeaders,
      storageState: { cookies: [], origins: [] },
      javaScriptEnabled,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    });
    try {
      const page = await context.newPage();
      await gotoApp(page, routes.home(locale), info, { marker: 'public-entry-hero' });
      const benefits = page.getByRole('region', { name: copy.title });
      await expect(benefits.locator('details:visible')).toHaveCount(10);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByTestId('public-home-accident')).toHaveAttribute('href', /\/help-now$/);
      if (!javaScriptEnabled) return;
      await expect(page.getByTestId('public-mobile-nav')).toBeVisible();
      await declineCookies(page);

      await Promise.all(
        Object.entries(codes).flatMap(([group, members]) => {
          const section = benefits.locator(`[data-benefit-group="${group}"]`);
          return [
            expect(section.locator('details')).toHaveCount(members.length),
            ...members.map(code => expect(section.locator(`#benefit-${code}`)).toBeVisible()),
          ];
        })
      );
      const limits = benefits.locator('[data-benefit-group] > p');
      await expect(limits.filter({ hasText: copy.outsideLimit })).toBeVisible();
      await expect(limits.filter({ hasText: copy.informationLimit })).toBeVisible();
      await expect(limits.filter({ hasText: copy.pilotLimit })).toBeVisible();

      const all = benefits.getByRole('radio', { name: `${copy.all} · 10`, exact: true });
      await expect(all).toBeChecked();
      await all.press('ArrowRight');
      await expect(
        benefits.getByRole('radio', { name: `${copy.pilot} · ${codes.pilot.length}`, exact: true })
      ).toBeChecked();
      await expect(benefits.locator('details:visible')).toHaveCount(1);

      await benefits.locator('label').filter({ hasText: copy.information }).tap();
      await expect(
        benefits.getByRole('radio', {
          name: `${copy.information} · ${codes.information.length}`,
          exact: true,
        })
      ).toBeChecked();
      await expect(benefits.locator('details:visible')).toHaveCount(3);
      await expect(benefits.locator('#benefit-s04 summary')).toContainText(
        copy.services.s04.summary
      );
      await benefits.locator('#benefit-s04 summary').press('Enter');
      await expect(benefits.getByText(copy.services.s04.description)).toBeVisible();

      await benefits.locator('label').filter({ hasText: copy.outside }).tap();
      await expect(
        benefits.getByRole('radio', {
          name: `${copy.outside} · ${codes.outside.length}`,
          exact: true,
        })
      ).toBeChecked();
      await runSequentially(codes.outside, async code => {
        const benefit = benefits.locator(`#benefit-${code}`);
        await expect(benefit.getByText(copy.services[code].description)).toBeVisible();
        await benefit.locator('summary').tap();
        await expect(benefit.getByText(copy.services[code].description)).toBeVisible();
        await expect(benefit.locator('a, button, form, input, textarea, select')).toHaveCount(0);
      });

      await benefits.locator('label').filter({ hasText: copy.all }).tap();
      await expect(all).toBeChecked();
      await expect(benefits.locator('details:visible')).toHaveCount(10);

      await page.getByTestId('public-home-entry-vehicle').tap();
      await expect(page).toHaveURL(/#public-offer-title$/);
      await expect(page.locator('#public-offer-title')).toBeVisible();
      await page.getByTestId('public-home-entry-flight').tap();
      await expect(page).toHaveURL(/#home-flight-limit$/);
      await expect(page.getByTestId('home-flight-limit')).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
