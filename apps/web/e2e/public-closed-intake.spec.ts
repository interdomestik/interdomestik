import { openPublicHomeRow } from './fixtures/public-home-rows';
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import mkHero from '../src/messages/mk/hero.json';
import mkFlight from '../src/messages/mk/flightJourney.json';
import sqHero from '../src/messages/sq/hero.json';
import sqFlight from '../src/messages/sq/flightJourney.json';
import { declineCookies } from './fixtures/cookie-choice';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { withClosedPublicIntake } from './fixtures/public-closed-intake';

const SITUATIONS = ['vehicle', 'injury', 'property', 'flight'] as const;

function market(info: TestInfo) {
  return routes.getLocale(info) === 'mk'
    ? {
        copy: mkHero.hero.publicEntry,
        flight: mkFlight.flightJourney,
        tenant: 'tenant_mk' as const,
      }
    : {
        copy: sqHero.hero.publicEntry,
        flight: sqFlight.flightJourney,
        tenant: 'tenant_ks' as const,
      };
}

async function withVisitor(
  browser: Browser,
  info: TestInfo,
  options: { javaScriptEnabled: boolean; viewport: { width: number; height: number } },
  run: (page: Page) => Promise<void>
) {
  const context = await browser.newContext({
    baseURL: info.project.use.baseURL,
    extraHTTPHeaders: info.project.use.extraHTTPHeaders,
    storageState: undefined,
    ...options,
  });
  try {
    await run(await context.newPage());
  } finally {
    await context.close();
  }
}

async function openClosedHome(page: Page, info: TestInfo) {
  await gotoApp(page, routes.home(info), info, { marker: 'public-entry-hero' });
  await openPublicHomeRow(page, 'public-entry-after-shortcut');
  await expect(page.getByTestId('free-start-intake-shell')).toHaveCount(0);
  for (const situation of SITUATIONS) {
    await expect(
      page.getByTestId(`public-entry-${situation}`).filter({ visible: true })
    ).toBeVisible();
    await expect(page.getByTestId(`closed-situation-${situation}`)).toBeHidden();
  }
}

/** The chosen guidance is the only one shown, starts below the sticky header and says the truth. */
async function expectGuidance(page: Page, info: TestInfo, chosen: (typeof SITUATIONS)[number]) {
  const { copy, flight } = market(info);
  for (const situation of SITUATIONS) {
    const guidance = page.getByTestId(`closed-situation-${situation}`);
    await (situation === chosen ? expect(guidance).toBeVisible() : expect(guidance).toBeHidden());
  }
  const guidance = page.getByTestId(`closed-situation-${chosen}`);
  const heading = guidance.getByRole('heading', { level: 2, name: copy[chosen], exact: true });
  await expect(heading).toBeInViewport({ ratio: 1 });
  const header = await page.getByTestId('public-header').boundingBox();
  await expect
    .poll(async () => (await heading.boundingBox())!.y)
    .toBeGreaterThanOrEqual(header!.y + header!.height);
  await expect(guidance).toContainText(
    chosen === 'flight' ? flight.result.boundary : copy.closedBody
  );
  await expect(guidance).toContainText(copy.closedContact);
  await expect(page.locator('a[href^="https://wa.me/"]').first()).toBeVisible();
}

test.describe('public home while the public intake is closed', { tag: '@closes-switch' }, () => {
  test('gives all four choices a visible and truthful outcome', async ({ browser }, info) => {
    await withClosedPublicIntake(market(info).tenant, async () => {
      const options = { javaScriptEnabled: true, viewport: { width: 390, height: 844 } };
      await withVisitor(browser, info, options, async page => {
        await openClosedHome(page, info);
        await declineCookies(page);

        for (const situation of SITUATIONS) {
          await page.getByTestId(`public-entry-${situation}`).click();
          await expectGuidance(page, info, situation);
        }
        await page.goBack();
        await expectGuidance(page, info, 'property');

        const vehicle = page.getByTestId('public-entry-vehicle');
        await vehicle.focus();
        await vehicle.press('Enter');
        await expectGuidance(page, info, 'vehicle');
        await expect(page.getByTestId('closed-situation-vehicle')).toBeFocused();
      });
    });
  });

  test('gives the same outcome without JavaScript on a narrow phone', async ({ browser }, info) => {
    await withClosedPublicIntake(market(info).tenant, async () => {
      const options = { javaScriptEnabled: false, viewport: { width: 320, height: 720 } };
      await withVisitor(browser, info, options, async page => {
        for (const situation of SITUATIONS) {
          await openClosedHome(page, info);
          await page.getByTestId(`public-entry-${situation}`).click();
          await expectGuidance(page, info, situation);
          expect(
            await page.locator('html').evaluate(root => root.scrollWidth <= root.clientWidth)
          ).toBe(true);
        }
      });
    });
  });
});
