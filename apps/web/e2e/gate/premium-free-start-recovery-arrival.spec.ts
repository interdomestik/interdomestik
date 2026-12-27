import { openPublicHomeRow } from '../fixtures/public-home-rows';
import { expect, test, type TestInfo } from '@playwright/test';

import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

import en from '../../src/messages/en/freeStart.json';
import sq from '../../src/messages/sq/freeStart.json';
import mk from '../../src/messages/mk/freeStart.json';
import sr from '../../src/messages/sr/freeStart.json';
import de from '../../src/messages/de/freeStart.json';

const KEY = 'interdomestik_free_start_recovery_v1';
const LOCK = 'interdomestik:free-start:anonymous-draft:v1';
const catalogs = { en, sq, mk, sr, de };

function recoveryDraft(category: 'vehicle' | 'property') {
  const now = Date.now();
  return JSON.stringify({
    version: 1,
    draft: {
      category,
      issueType: category === 'vehicle' ? 'parking_damage' : 'water_damage',
      desiredOutcome: 'repair',
      resumeStep: 'details',
      summary: category === 'vehicle' ? 'A parked vehicle was scratched.' : 'A tap leaked.',
    },
    updatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
}

function recoveryOrigin(info: TestInfo) {
  const configured = process.env.IDA_RECOVERY_ORIGIN?.trim() || process.env.IDA_HOST?.trim();
  if (!configured) throw new Error('The configured neutral recovery host is required.');
  const target = new URL(configured.includes('://') ? configured : `http://${configured}`);
  if (!process.env.IDA_RECOVERY_ORIGIN && target.hostname === 'ida.127.0.0.1.nip.io') {
    target.hostname = 'ida.localhost';
  }
  expect(target.port).toBe(new URL(String(info.project.use.baseURL)).port);
  return target.origin;
}

for (const locale of ['en', 'sq', 'mk', 'sr', 'de'] as const) {
  for (const category of ['vehicle', 'property'] as const) {
    test(`${locale} ${category} entry exposes both recovery decisions at 390×844`, async ({
      browser,
    }, info) => {
      const origin = recoveryOrigin(info);
      const context = await browser.newContext({
        baseURL: origin,
        extraHTTPHeaders: {},
        ignoreHTTPSErrors: Boolean(info.project.use.ignoreHTTPSErrors),
        storageState: undefined,
        viewport: { width: 390, height: 844 },
      });
      const raw = recoveryDraft(category);
      try {
        await context.addInitScript(
          ({ key, raw, origin }) => {
            if (location.origin === origin) localStorage.setItem(key, raw);
          },
          { key: KEY, raw, origin }
        );
        const page = await context.newPage();
        const response = await gotoApp(page, routes.home(locale), info, {
          baseURL: origin,
          marker: 'public-entry-hero',
        });
        expect([200, 304]).toContain(response?.status());
        expect(await page.evaluate(() => isSecureContext && Boolean(navigator.locks))).toBe(true);
        const organizer = page.getByTestId('premium-free-start-organizer');
        const offer = organizer.getByTestId('anonymous-draft-recovery-offer');
        await expect(offer).toHaveAttribute('aria-busy', 'false');
        const hero = page.getByTestId(`public-entry-${category}`);
        await expect(hero).toHaveAttribute('data-public-entry-ready', 'true');
        // This ordinary preference is separate from the single situation activation.
        await page.getByTestId('cookie-consent-decline').click();
        await expect(page.getByTestId('cookie-consent-banner')).toHaveCount(0);
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        await openPublicHomeRow(page, 'public-entry-after-shortcut');
        await hero.click();

        const copy = catalogs[locale].freeStart;
        const recovery = JSON.parse(copy.secureSave).recovery as {
          body: string;
          offerBody: string;
          offerHeading: string;
          privateDevice: string;
          continue: string;
          discard: string;
        };
        const heading = offer.getByRole('heading', { name: recovery.offerHeading, exact: true });
        await expect(heading).toBeFocused();
        await page.evaluate(
          () =>
            new Promise<void>(resolve =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
            )
        );
        await expect(heading).toBeInViewport({ ratio: 1 });
        const headerBottom = await page
          .getByTestId('public-header')
          .evaluate(element => element.getBoundingClientRect().bottom);
        expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(headerBottom);
        const paragraphs = offer.locator('p');
        const expectedCopy = [
          recovery.body,
          recovery.offerBody,
          copy.localRecoveryDisclosure.eligible,
          copy.localRecoveryDisclosure.lifecycle,
          copy.localRecoveryDisclosure.securePath,
          recovery.privateDevice,
        ];
        const actualCopy = await paragraphs.allTextContents();
        let previous = -1;
        for (const text of expectedCopy) {
          const position = actualCopy.indexOf(text);
          expect(position).toBeGreaterThan(previous);
          previous = position;
        }
        for (const label of [recovery.continue, recovery.discard]) {
          const button = offer.getByRole('button', { name: label, exact: true });
          await expect(button).toBeEnabled();
          await expect(button).toBeInViewport({ ratio: 1 });
          const geometry = await button.evaluate(element => {
            const rect = element.getBoundingClientRect();
            const header = document.querySelector('[data-testid="public-header"]');
            return {
              height: rect.height,
              unobscured:
                Math.min(innerHeight, rect.bottom) -
                Math.max(rect.top, header?.getBoundingClientRect().bottom ?? 0),
              disclosuresBefore: [...element.closest('section')!.querySelectorAll('p')]
                .filter(node => !node.classList.contains('sr-only'))
                .every(node =>
                  Boolean(node.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)
                ),
            };
          });
          expect(geometry.height).toBeGreaterThanOrEqual(48);
          expect(geometry.unobscured).toBeGreaterThanOrEqual(44);
          expect(geometry.disclosuresBefore).toBe(true);
        }
        await expect(offer).toHaveAttribute('aria-busy', 'false');
        await expect(organizer.getByTestId('free-start-recovery-editor')).toHaveAttribute(
          'inert',
          ''
        );
        expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(raw);
      } finally {
        await context.close();
      }
    });
  }
}

test('entry changes the fragment once without moving the viewport while recovery is pending', async ({
  browser,
}, info) => {
  const origin = recoveryOrigin(info);
  const context = await browser.newContext({
    baseURL: origin,
    extraHTTPHeaders: {},
    ignoreHTTPSErrors: Boolean(info.project.use.ignoreHTTPSErrors),
    storageState: undefined,
    viewport: { width: 390, height: 844 },
  });
  try {
    await context.addInitScript(
      ({ origin, key, draft }) => {
        if (location.origin === origin) localStorage.setItem(key, draft);
      },
      { origin, key: KEY, draft: recoveryDraft('vehicle') }
    );
    const page = await context.newPage();
    const home = routes.home('en');
    const url = new URL(`${home}?probe=recovery`, origin);
    await gotoApp(page, { pathname: `${home}/`, search: url.search }, info, {
      baseURL: origin,
      marker: 'public-entry-hero',
    });
    await expect(page).toHaveURL(url.href);
    await page.getByTestId('cookie-consent-decline').click();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const offer = page.getByTestId('anonymous-draft-recovery-offer');
    await expect(offer).toHaveAttribute('aria-busy', 'false');
    await page.evaluate(async lock => {
      // Closing the context releases this lock and its pending recovery request.
      await new Promise<void>(acquired => {
        void navigator.locks.request(lock, () => {
          acquired();
          return new Promise<void>(() => {});
        });
      });
    }, LOCK);
    await offer.getByRole('button', { name: 'Continue with these notes' }).click();
    await expect(offer).toHaveAttribute('aria-busy', 'true');

    const historyLength = await page.evaluate(() => history.length);
    url.hash = '#free-start-intake';
    const intake = page.getByTestId('free-start-intake-shell');
    for (const category of ['vehicle', 'property'] as const) {
      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      const action = page.getByTestId(`public-entry-${category}`);
      await expect(action).toHaveAttribute('data-public-entry-ready', 'true');
      await action.scrollIntoViewIfNeeded();
      expect(await intake.evaluate(section => section.getBoundingClientRect().top)).toBeGreaterThan(
        100
      );
      const scrollY = await page.evaluate(() => window.scrollY);
      await action.click();
      await expect(page).toHaveURL(url.href);
      const currentScroll = await page.evaluate(
        () => new Promise<number>(resolve => requestAnimationFrame(() => resolve(window.scrollY)))
      );
      expect(currentScroll).toBe(scrollY);
      expect(await page.evaluate(() => history.length)).toBe(historyLength + 1);
      await expect(offer).toHaveAttribute('aria-busy', 'true');
    }
  } finally {
    await context.close();
  }
});
