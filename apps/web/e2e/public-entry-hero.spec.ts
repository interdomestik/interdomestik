import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { declineCookies } from './fixtures/cookie-choice';
import { routes, type Locale } from './routes';
import { withAnonymousPage } from './utils/anonymous-context';
import { gotoApp } from './utils/navigation';

const viewports = [
  { width: 320, height: 720 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 900 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 844, height: 390 },
];

async function openHero(page: Page, info: TestInfo, locale: Locale = 'sq') {
  await gotoApp(page, routes.home(locale), info, { marker: 'public-entry-hero' });
  return page.getByTestId('public-entry-hero');
}

async function expectFits(locator: Locator) {
  expect(await locator.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
}

async function expectContrast(hero: Locator) {
  const ratios = await hero.locator('h1, p, a, span, small').evaluateAll(elements => {
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (value: string) => {
      const channels = rgb(value).map(channel => {
        const n = channel / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const background = (el: Element) => {
      let node: Element | null = el;
      while (node) {
        const value = getComputedStyle(node).backgroundColor;
        if (value !== 'rgba(0, 0, 0, 0)') return value;
        node = node.parentElement;
      }
      return 'rgb(255, 255, 255)';
    };
    return elements
      .filter(el => el.children.length === 0 && el.textContent?.trim())
      .map(el => {
        const fg = luminance(getComputedStyle(el).color);
        const bg = luminance(background(el));
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      });
  });
  expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
}

test.describe('Help Now public entry', () => {
  test('keeps truthful help-first behavior in all locales', async ({ browser }, info) => {
    await withAnonymousPage(browser, info, async page => {
      for (const locale of ['sq', 'en', 'sr', 'mk', 'de'] as const) {
        const hero = await openHero(page, info, locale);
        await expect(hero.getByRole('heading', { level: 1 })).toBeVisible();
        for (const id of ['vehicle', 'injury', 'property'] as const) {
          await expect(hero.getByTestId(`public-entry-${id}`)).toHaveAttribute(
            'href',
            /#free-start-intake$/
          );
        }
        await expect(hero.getByTestId('public-entry-flight')).toHaveAttribute(
          'href',
          /#flight-guidance$/
        );
        // One ordinary help card, and one WhatsApp contact in it.
        await expect(hero.getByTestId('public-help-card')).toHaveCount(1);
        await expect(hero.locator('a[href^="https://wa.me/"]')).toHaveCount(1);
        const retired = hero.locator('[data-testid="public-entry-membership"],a[href*="/pricing"]');
        await expect(retired).toHaveCount(0);
        await expect(hero.locator(':scope > div > div')).toHaveCount(2);
        await expect(hero).not.toContainText(/4\.9|8[.,]500|100\s?%|24\/7|guarantee|garant/i);
        await expectFits(hero);
      }
    });
  });

  test('shows only the confirmed channels of the country, equal in size', async ({
    browser,
  }, info) => {
    await withAnonymousPage(browser, info, async page => {
      const isMk = routes.getLocale(info) === 'mk';
      await page.setViewportSize({ width: 390, height: 844 });
      const hero = await openHero(page, info, isMk ? 'mk' : 'sq');
      const whatsapp = hero.getByTestId('public-help-whatsapp');
      const viber = hero.getByTestId('public-help-viber');
      await expect(whatsapp).toHaveAttribute(
        'href',
        isMk ? 'https://wa.me/38970337140' : 'https://wa.me/38349900600'
      );
      await expect(hero.getByTestId('public-help-card')).toContainText(
        isMk ? '+389 70 337 140' : '+383 49 900 600'
      );
      if (isMk) {
        await expect(viber).toHaveCount(0);
        // The Albanian page of the same country must not borrow the Kosovo account.
        await openHero(page, info, 'sq');
        await expect(whatsapp).toHaveAttribute('href', 'https://wa.me/38970337140');
        await expect(viber).toHaveCount(0);
        return;
      }
      await expect(viber).toBeVisible();
      const shownNumber = hero
        .getByText('+383 49 900 600', { exact: true })
        .filter({ visible: true });
      await expect(shownNumber).toHaveCount(1);
      const [first, second] = [await whatsapp.boundingBox(), await viber.boundingBox()];
      expect(Math.abs(first!.width - second!.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(first!.height - second!.height)).toBeLessThanOrEqual(1);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(shownNumber).toHaveCount(2);
      const [wideFirst, wideSecond] = [await whatsapp.boundingBox(), await viber.boundingBox()];
      expect(Math.abs(wideFirst!.height - wideSecond!.height)).toBeLessThanOrEqual(1);
      await viber.click();
      await expect(hero.getByRole('status')).not.toBeEmpty();
      await expect(hero.getByTestId('public-help-card')).toContainText('+383 49 900 600');
    });
  });

  test('shows every choice and the emergency advice on the first phone screen', async ({
    browser,
  }, info) => {
    await withAnonymousPage(browser, info, async page => {
      await page.setViewportSize({ width: 390, height: 844 });
      const hero = await openHero(page, info, routes.getLocale(info) === 'mk' ? 'mk' : 'sq');
      await declineCookies(page);
      for (const id of ['vehicle', 'injury', 'property', 'flight'] as const) {
        await expect(hero.getByTestId(`public-entry-${id}`)).toBeInViewport({ ratio: 1 });
      }
      await expect(hero.getByTestId('public-entry-emergency')).toBeInViewport({ ratio: 1 });
    });
  });

  test('fits a narrow screen with doubled text', async ({ browser }, info) => {
    await withAnonymousPage(browser, info, async page => {
      await page.setViewportSize({ width: 320, height: 720 });
      const hero = await openHero(page, info, routes.getLocale(info) === 'mk' ? 'mk' : 'sq');
      await hero.getByTestId('public-entry-property').click();
      await expect(page.getByTestId('free-start-intake-shell')).toBeVisible();
      await page.addStyleTag({ content: 'html{font-size:200%!important}' });
      await expectFits(page.locator('html'));
    });
  });

  test('keeps header and Hero keyboard access', async ({ browser }, info) => {
    await withAnonymousPage(browser, info, async page => {
      const hero = await openHero(page, info);
      const language = page.getByRole('button', { name: /gjuha/i });
      await language.focus();
      await expect(language).toBeFocused();
      await language.press('Enter');
      await expect(page.getByTestId('public-locale-option')).toHaveCount(5);
      await language.press('Escape');

      const vehicle = hero.getByTestId('public-entry-vehicle');
      await vehicle.focus();
      await expect(vehicle).toBeFocused();
      await vehicle.press('Enter');
      await expect(page).toHaveURL(/#free-start-intake$/);
    });
  });

  test('keeps mobile reflow, targets, contrast, and reduced motion', async ({ browser }, info) => {
    await withAnonymousPage(browser, info, async page => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        const locale: Locale = viewport.width === 390 ? 'mk' : 'sq';
        const hero = await openHero(page, info, locale);
        await expectFits(page.locator('html'));
        await expectFits(hero);
        for (const action of await hero.locator('a, button').all()) {
          const box = await action.boundingBox();
          expect(box?.height).toBeGreaterThanOrEqual(44);
          expect(box?.width).toBeGreaterThanOrEqual(44);
        }
        await expectContrast(hero);
        const duration = await hero
          .getByTestId('public-entry-vehicle')
          .locator('svg:last-child')
          .evaluate(element => Number.parseFloat(getComputedStyle(element).transitionDuration));
        expect(duration).toBeLessThan(0.001);
        if ([375, 390, 1440].includes(viewport.width)) {
          await hero.screenshot({
            path: info.outputPath(`help-now-${locale}-${viewport.width}.png`),
          });
        }
      }
    });
  });
});
