import { expectPublicAnswer } from '../fixtures/public-facts';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import {
  expectRecoveryLocked,
  openDeviceDetails,
  openSaveArea,
  settleRecovery,
} from './public-save-options.fixture';

const KEY = 'interdomestik_free_start_recovery_v1';
// Same value as ANONYMOUS_DRAFT_LOCK_NAME in anonymous-draft-recovery.ts.
const LOCK = 'interdomestik:free-start:anonymous-draft:v1';
const SUMMARY = 'Scratch on the left door of a parked vehicle.';

function recoveryOrigin() {
  const configured = process.env.IDA_RECOVERY_ORIGIN?.trim() || process.env.IDA_HOST?.trim();
  if (!configured) throw new Error('The configured neutral recovery host is required.');
  const target = new URL(configured.includes('://') ? configured : `http://${configured}`);
  if (!process.env.IDA_RECOVERY_ORIGIN && target.hostname === 'ida.127.0.0.1.nip.io') {
    target.hostname = 'ida.localhost';
  }
  return target.origin;
}

async function newContext(browser: Browser, info: TestInfo) {
  return browser.newContext({
    baseURL: recoveryOrigin(),
    extraHTTPHeaders: {},
    ignoreHTTPSErrors: Boolean(info.project.use.ignoreHTTPSErrors),
    storageState: undefined,
  });
}

/** Seed one eligible browser draft once per tab session, so a later navigation keeps the outcome. */
async function seedKnownDraft(context: BrowserContext, origin: string) {
  const now = Date.now();
  const raw = JSON.stringify({
    version: 1,
    draft: {
      category: 'vehicle',
      issueType: 'parking_damage',
      desiredOutcome: 'repair',
      resumeStep: 'details',
      summary: SUMMARY,
    },
    updatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await context.addInitScript(
    ({ key, raw, origin }) => {
      if (location.origin !== origin || sessionStorage.getItem('free-start-seeded')) return;
      sessionStorage.setItem('free-start-seeded', '1');
      localStorage.setItem(key, raw);
    },
    { key: KEY, raw, origin }
  );
  return raw;
}

async function openHome(page: Page, info: TestInfo) {
  // Every visit is a new document; the same address with its fragment alone would load nothing.
  const visit = await gotoApp(page, routes.freeStart('en'), info, {
    baseURL: recoveryOrigin(),
    marker: 'free-start-intake-shell',
  });
  const response = visit ?? (await page.reload());
  expect([200, 304]).toContain(response?.status());
  const organizer = page.getByTestId('premium-free-start-organizer');
  await expect(organizer).toBeVisible();
  return organizer;
}

const stored = (page: Page) => page.evaluate(key => localStorage.getItem(key), KEY);

test.describe('Free Start recovery states', () => {
  test('empty browser offers a usable save panel without activating any save', async ({
    browser,
  }, info) => {
    const context = await newContext(browser, info);
    try {
      const page = await context.newPage();
      const organizer = await openHome(page, info);
      expect(await settleRecovery(organizer)).toBe('ready');
      await openSaveArea(organizer);
      await expect(organizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0);
      await expect(organizer.getByTestId('free-start-secure-save-band')).toBeVisible();
      await expect(organizer.getByTestId('free-start-recovery-secure-actions')).not.toHaveAttribute(
        'inert'
      );
      await expect(organizer.getByTestId('free-start-recovery-editor')).not.toHaveAttribute(
        'inert'
      );
      await openDeviceDetails(organizer);
      await expect(organizer.getByTestId('browser-recovery-enable')).toBeEnabled();
      expect(await stored(page)).toBeNull();
    } finally {
      await context.close();
    }
  });

  test('known draft in two tabs stays locked until chosen and restores the original notes', async ({
    browser,
  }, info) => {
    const context = await newContext(browser, info);
    try {
      const raw = await seedKnownDraft(context, recoveryOrigin());
      // Hold the shared read lock from a sibling tab so the first tab is caught mid-read.
      const holder = await context.newPage();
      await holder.goto(`${recoveryOrigin()}/favicon.ico`);
      await holder.evaluate(lock => {
        const view = window as unknown as { __held?: boolean; __release?: () => void };
        void navigator.locks.request(
          lock,
          { mode: 'exclusive' },
          () =>
            new Promise<void>(resolve => {
              view.__held = true;
              view.__release = resolve;
            })
        );
      }, LOCK);
      await expect
        .poll(() =>
          holder.evaluate(() => Boolean((window as unknown as { __held?: boolean }).__held))
        )
        .toBe(true);
      const first = await context.newPage();
      const firstOrganizer = await openHome(first, info);
      // A pending request behind the holder proves the client hydrated and its read is queued;
      // the server-rendered HTML alone could not produce it.
      await expect
        .poll(() =>
          first.evaluate(
            lock =>
              navigator.locks
                .query()
                .then(state => (state.pending ?? []).filter(item => item.name === lock).length),
            LOCK
          )
        )
        .toBe(1);
      // During the initial read nothing may accept input and no offer exists yet.
      await expect(firstOrganizer.getByTestId('free-start-recovery-editor')).toHaveAttribute(
        'inert',
        ''
      );
      await expect(
        firstOrganizer.getByTestId('free-start-recovery-secure-actions')
      ).toHaveAttribute('inert', '');
      await expect(firstOrganizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0);
      await holder.evaluate(() => (window as unknown as { __release?: () => void }).__release?.());
      const second = await context.newPage();
      const secondOrganizer = await openHome(second, info);
      for (const organizer of [firstOrganizer, secondOrganizer]) {
        expect(await settleRecovery(organizer)).toBe('offer');
        await expectRecoveryLocked(organizer);
      }
      expect(await stored(first)).toBe(raw);

      await firstOrganizer.getByRole('button', { name: 'Continue with these notes' }).click();
      await expect(firstOrganizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0);
      await expect(firstOrganizer.getByLabel('Brief summary')).toHaveValue(SUMMARY);
      await expectPublicAnswer(firstOrganizer, 'issueType', 'parking_damage');
      await expectPublicAnswer(firstOrganizer, 'desiredOutcome', 'repair');
      await expect(firstOrganizer.getByTestId('free-start-recovery-editor')).not.toHaveAttribute(
        'inert'
      );
      // The other tab has not chosen: it keeps its lock and the browser copy is untouched.
      await expectRecoveryLocked(secondOrganizer);
      expect(JSON.parse((await stored(second)) ?? '{}').draft.summary).toBe(SUMMARY);
    } finally {
      await context.close();
    }
  });

  test('discarding a known draft stays discarded after navigating back to the page', async ({
    browser,
  }, info) => {
    const context = await newContext(browser, info);
    try {
      await seedKnownDraft(context, recoveryOrigin());
      const page = await context.newPage();
      const organizer = await openHome(page, info);
      expect(await settleRecovery(organizer)).toBe('offer');
      await expectRecoveryLocked(organizer);
      await organizer.getByRole('button', { name: 'Discard from this device' }).click();
      await expect(organizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0);
      await expect.poll(() => stored(page)).toBeNull();

      const returned = await openHome(page, info);
      expect(await settleRecovery(returned)).toBe('ready');
      await openSaveArea(returned);
      await expect(returned.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0);
      await expect(returned.getByTestId('free-start-secure-save-band')).toBeVisible();
      expect(await stored(page)).toBeNull();
    } finally {
      await context.close();
    }
  });
});
