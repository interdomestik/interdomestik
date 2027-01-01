import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import mkHero from '../src/messages/mk/hero.json';
import sqHero from '../src/messages/sq/hero.json';
import { declineCookies } from './fixtures/cookie-choice';
import { expectDisplayOnlyPricing, openPublicHomeRow } from './fixtures/public-home-rows';
import {
  withClosedNewSales,
  withClosedPublicIntake,
  withOpenSwitches,
} from './fixtures/public-closed-intake';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { runSequentially } from './utils/run-sequentially';

type State = 'closed' | 'open';

function market(info: TestInfo) {
  return routes.getLocale(info) === 'mk'
    ? {
        copy: mkHero.hero.story,
        publicEntry: mkHero.hero.publicEntry,
        locale: 'mk' as const,
        office: 'https://wa.me/38970337140',
        tenant: 'tenant_mk' as const,
      }
    : {
        copy: sqHero.hero.story,
        publicEntry: sqHero.hero.publicEntry,
        locale: 'sq' as const,
        office: 'https://wa.me/38349900600',
        tenant: 'tenant_ks' as const,
      };
}

/** What only this situation shows, so a choice that leaves the previous one in view fails. */
const CHOSEN = {
  vehicle: '[data-testid="free-start-urgent-advice"][data-category="vehicle"]',
  property: '[data-testid="free-start-urgent-advice"][data-category="property"]',
  injury: '[data-testid="injury-safety-journey"]',
  flight: '[data-testid="flight-disruption-journey"]',
} as const;

async function withVisitor(
  browser: Browser,
  info: TestInfo,
  run: (page: Page) => Promise<void>,
  options: { javaScriptEnabled?: boolean; width?: number } = {}
) {
  const context = await browser.newContext({
    baseURL: info.project.use.baseURL,
    extraHTTPHeaders: info.project.use.extraHTTPHeaders,
    javaScriptEnabled: options.javaScriptEnabled ?? true,
    storageState: undefined,
    viewport: { width: options.width ?? 390, height: options.width === 320 ? 720 : 844 },
  });
  try {
    await run(await context.newPage());
  } finally {
    await context.close();
  }
}

/** A visitor of the open page; no other worker can close a switch meanwhile. */
const withOpenVisitor: typeof withVisitor = (browser, info, run, options) =>
  withOpenSwitches(market(info).tenant, () => withVisitor(browser, info, run, options));

async function openStory(page: Page, info: TestInfo, state: State) {
  const { copy, locale, publicEntry } = market(info);
  await gotoApp(page, routes.home(locale), info, { marker: 'public-entry-hero' });
  const story = page.getByTestId('home-story');
  await expect(story).toHaveAttribute('data-state', state);
  await openPublicHomeRow(page, 'public-home-services');
  await openPublicHomeRow(page, 'public-home-membership');
  await expect(story.getByRole('heading', { level: 2 })).toHaveText([
    publicEntry.offer.title,
    copy.services.title,
    copy.membership.title,
    copy.free.title,
    copy.steps.title,
    copy.trust.title,
    copy.questions.title,
  ]);
  // The legal basis stands before the other services, which stay closed until asked.
  await expect(page.getByTestId('home-services').getByRole('heading', { level: 3 })).toHaveText([
    copy.services.legal.title,
    copy.services.assist.title,
    copy.services.further.title,
  ]);
  await expect(page.getByTestId('home-services').locator('details[open]')).toHaveCount(0);
  // The limit for flights stands beside the flight choice in both states.
  await expect(page.locator('#after-accident').getByTestId('home-flight-limit')).toHaveText(
    publicEntry.after.flights
  );
  return story;
}

const noOverflow = (page: Page) =>
  page.locator('html').evaluate(root => root.scrollWidth <= root.clientWidth);

test.describe('the rest of the public home follows the switches', { tag: '@closes-switch' }, () => {
  // The switches belong to the whole tenant, so these tests never run side by side.
  test.describe.configure({ mode: 'serial' });

  test('offers the membership while sales are open', async ({ browser }, info) => {
    const { copy } = market(info);
    await withOpenVisitor(browser, info, async page => {
      const story = await openStory(page, info, 'open');
      await expect(story.locator('a[href*="/pricing"]')).toHaveText([copy.membership.action]);
      await expect(page.getByTestId('public-home-plans')).toHaveAttribute('href', /\/pricing$/);
      await expect(story).not.toContainText(copy.membership.closedNote);
    });
  });

  for (const closed of ['sales', 'intake'] as const) {
    test(`shows plans without purchase while the ${closed} switch is closed`, async ({
      browser,
    }, info) => {
      const { copy, locale, office, publicEntry, tenant } = market(info);
      const withClosed = closed === 'sales' ? withClosedNewSales : withClosedPublicIntake;
      await withClosed(tenant, async () => {
        await withVisitor(browser, info, async page => {
          const story = await openStory(page, info, 'closed');
          const href = routes.pricing(locale);
          const plans = page.getByTestId('public-entry-hero').getByTestId('public-home-plans');
          await expect(plans).toBeVisible();
          await expect(plans).toHaveAttribute('href', href);
          await expect(
            page.getByTestId('public-mobile-nav').locator(`a[href="${href}"]`)
          ).toBeVisible();
          await expect(story).toContainText(copy.membership.closedNote);
          await expect(
            story.getByRole('link', { name: copy.membership.memberAction })
          ).toHaveAttribute('href', /\/login$/);
          // Joining is a question to the office, which the visitor sends by hand.
          await declineCookies(page);
          await story.getByRole('link', { name: copy.membership.askAction }).click();
          const step = page.getByTestId('public-step-member');
          await expect(step.getByTestId('public-step-whatsapp')).toHaveAttribute(
            'href',
            `${office}?text=${encodeURIComponent(publicEntry.step.member.message)}`
          );
          await page.keyboard.press('Escape');
          await expect(step).toHaveCount(0);
          await plans.click();
          await expect(page).toHaveURL(url => url.pathname === routes.pricing(locale));
          await expectDisplayOnlyPricing(page);
          await gotoApp(page, routes.login(locale), info, { marker: 'auth-ready' });
          await expect(page.locator('a[href*="/pricing"]')).toHaveCount(0);
          await page.locator('a[href$="#membership"]').click();
          await expect(page.locator('#membership')).toBeInViewport();
        });
      });
    });
  }
  test('opens the questions and reaches the choices by keyboard', async ({ browser }, info) => {
    const { copy, tenant } = market(info);
    await withClosedPublicIntake(tenant, async () => {
      await withVisitor(browser, info, async page => {
        const story = await openStory(page, info, 'closed');
        await declineCookies(page);
        const { title, text } = copy.questions.items.year;
        const question = story.locator('summary', { hasText: title });
        await expect(story.getByText(text)).toBeHidden();
        await question.focus();
        await page.keyboard.press('Enter');
        await expect(story.getByText(text)).toBeVisible();
        await page.keyboard.press('Tab');
        // The next stop after the last question opens the office.
        const contactRow = page.getByTestId('public-home-contact');
        await expect(contactRow).toBeFocused();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Tab');
        await expect(page.getByTestId('public-help-whatsapp')).toBeFocused();
        const free = story.getByRole('link', { name: copy.free.action });
        await expect(free).toHaveAttribute('href', /\/help-now$/);
      });
    });
  });
  test('works without JavaScript', async ({ browser }, info) => {
    const { copy, office, publicEntry } = market(info);
    await withOpenVisitor(
      browser,
      info,
      async page => {
        const story = await openStory(page, info, 'open');
        const { title, text } = copy.questions.items.insured;
        await story.locator('summary', { hasText: title }).click();
        await expect(story.getByText(text)).toBeVisible();
        // The guided intake cannot run here, so its choices lead to the written guidance.
        await openPublicHomeRow(page, 'public-entry-after-shortcut');
        await runSequentially(['vehicle', 'injury', 'property'] as const, async situation => {
          await page.getByTestId(`public-entry-${situation}`).click();
          const guidance = page.getByTestId('no-script-situations');
          await expect(guidance).toBeInViewport();
          const entry = guidance.locator('details', { hasText: publicEntry[situation] });
          await entry.locator('summary').click();
          await expect(entry.getByRole('listitem').first()).toBeVisible();
          await entry.locator('summary').click();
        });
        // Nothing offers to copy what cannot be copied here.
        await expect(page.getByTestId('public-help-viber')).toBeHidden();
        // A step that needs JavaScript stays a link to the office.
        await page.getByTestId('public-offer-action').click();
        await expect(page.getByTestId('public-help-card')).toBeInViewport();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        // The country decides the office, in the help card as in the footer; the language does not.
        await runSequentially(['sq', 'mk'] as const, async language => {
          await gotoApp(page, routes.home(language), info, { marker: 'public-entry-hero' });
          const offices = await page
            .locator('a[href^="https://wa.me/"]')
            .evaluateAll(links => links.map(link => link.getAttribute('href')));
          expect(offices).toEqual([office, office]);
        });
      },
      { javaScriptEnabled: false }
    );
  });
  test('fits 320 px with doubled text in both states', async ({ browser }, info) => {
    const { tenant } = market(info);
    const check = (state: State) =>
      (state === 'open' ? withOpenVisitor : withVisitor)(
        browser,
        info,
        async page => {
          await openStory(page, info, state);
          expect(await noOverflow(page)).toBe(true);
          await page.addStyleTag({ content: 'html{font-size:200%!important}' });
          expect(await noOverflow(page)).toBe(true);
          await declineCookies(page);
          await openPublicHomeRow(page, 'public-entry-after-shortcut');
          await page.getByTestId('public-entry-vehicle').click();
          await expect.poll(() => page.url()).toMatch(/#(?:free-start-intake|vehicle-guidance)$/);
          expect(await noOverflow(page)).toBe(true);
        },
        { width: 320 }
      );
    await check('open');
    await withClosedPublicIntake(tenant, () => check('closed'));
  });
  test('keeps the intake out of the way until a situation is chosen', async ({ browser }, info) => {
    await withOpenVisitor(browser, info, async page => {
      await openStory(page, info, 'open');
      await declineCookies(page);
      const intake = page.locator('#free-start-intake');
      await expect(intake).toBeHidden();
      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      await runSequentially(
        ['vehicle', 'property', 'injury', 'flight'] as const,
        async situation => {
          await page.getByTestId(`public-entry-${situation}`).click();
          await expect(intake).toBeVisible();
          await expect(page.getByTestId(`free-start-category-${situation}`)).toHaveCount(0);
          await expect(page.locator(CHOSEN[situation])).toBeVisible();
        }
      );
    });
  });
  test('shows one question at a time, by keyboard, at 320 px', async ({ browser }, info) => {
    await withOpenVisitor(
      browser,
      info,
      async page => {
        await openStory(page, info, 'open');
        await declineCookies(page);
        await openPublicHomeRow(page, 'public-entry-after-shortcut');
        const vehicle = page.getByTestId('public-entry-vehicle');
        await expect(vehicle).toHaveAttribute('data-public-entry-ready', 'true');
        await vehicle.focus();
        await page.keyboard.press('Enter');
        const questions = page.locator('[data-question]:visible');
        await expect(questions).toHaveCount(1);
        await expect(questions).toHaveAttribute('data-question', 'summary');
        await page.locator('#free-start-summary').fill('Dëmtim në parking.');
        await page.getByTestId('free-start-next-question').focus();
        await page.keyboard.press('Enter');
        await expect(questions).toHaveCount(1);
        await expect(questions).toHaveAttribute('data-question', 'issueType');
        await expect(questions.getByRole('heading')).toBeFocused();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await expect(questions).toHaveAttribute('data-question', 'incidentDate');
        await page.addStyleTag({ content: 'html{font-size:200%!important}' });
        expect(await noOverflow(page)).toBe(true);
      },
      { width: 320 }
    );
  });
});
