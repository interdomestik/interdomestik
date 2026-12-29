import type { Page } from '@playwright/test';
import {
  accountMarker,
  exchangeAccountCookies,
  expectNoPreviousImport,
  switchAccountAndReopenImport,
} from './staff-member-import-switch.fixture';
import {
  committedEffects,
  expect,
  managedRun,
  syntheticSheet,
  test,
  withRefusedSessionReads,
} from './wp18-member-import.fixture';

const SCREEN = '/staff/import';
const region = (page: Page) => page.getByRole('main').getByTestId('staff-member-import');

async function check(page: Page, sheet: ReturnType<typeof syntheticSheet>) {
  await region(page).locator('input[type="file"]').setInputFiles(sheet);
  await region(page).getByTestId('staff-import-check').click();
}
async function confirm(page: Page) {
  await region(page).getByRole('checkbox').check();
  await region(page).getByTestId('staff-import-submit').click();
}
const isAction = (request: { method(): string; headers(): Record<string, string> }) =>
  request.method() === 'POST' && 'next-action' in request.headers();

// The shared gate config discovers this file too. Only the managed WP-18 run registers its cases.
if (managedRun) {
  test.describe.configure({ mode: 'serial' });
  test.describe('WP-18: assigned staff member import', () => {
    test('previews without a write, then records one self-verified submission', async ({
      openAs,
      tenant,
    }) => {
      const page = await openAs('staff', SCREEN);
      await expect(page.getByTestId('staff-page-ready').filter({ visible: true })).toHaveCount(1);
      await expect(page.getByTestId('staff-member-import-page')).toHaveCount(1);
      await expect(region(page).getByTestId('staff-import-history-empty')).toBeVisible();
      const before = await committedEffects();
      await check(page, syntheticSheet(tenant, 0, 6));
      const summary = region(page).getByTestId('staff-import-eligible');
      await expect(summary.getByRole('heading', { level: 2 })).toBeFocused();
      await expect(summary.getByRole('row')).toHaveCount(3);
      // One card at a time: no file field stands beside a checked list.
      await expect(region(page).locator('input[type="file"]')).toHaveCount(0);
      await expect(region(page).getByTestId('staff-import-submit')).toBeDisabled();
      expect(await committedEffects()).toEqual(before);

      await confirm(page);
      await expect(region(page).getByTestId('staff-import-result-recorded')).toBeVisible();
      await expect(region(page).getByTestId('staff-import-history-row')).toHaveCount(2);
      await expect(page.locator('body')).not.toContainText('example.test');
      expect(await committedEffects()).toEqual({
        ...before,
        lists: before.lists + 2,
        rows: before.rows + 2,
        seats: before.seats + 1,
        receipts: before.receipts + 2,
        audits: before.audits + 2,
      });
      await page.reload();
      await expect(region(page).getByTestId('staff-import-history-row')).toHaveCount(2);
    });

    // WP-09: "Uploading the same sheet twice writes nothing the second time."
    test('recognizes the same sheet when it is uploaded again, and writes nothing', async ({
      openAs,
      tenant,
    }) => {
      const page = await openAs('staff', SCREEN);
      const before = await committedEffects();
      await check(page, syntheticSheet(tenant, 0, 6));
      await expect(region(page).getByTestId('staff-import-result-existing')).toBeVisible();
      await expect(region(page).getByTestId('staff-import-submit')).toHaveCount(0);
      expect(await committedEffects()).toEqual(before);
    });

    // WP-09: "A person who appears in two lists is reported before anything is written."
    test('reports a person of an earlier list before anything is written', async ({
      openAs,
      tenant,
    }) => {
      const page = await openAs('staff', SCREEN);
      const before = await committedEffects();
      // The first person stands in the recorded list of two; this sheet is another list.
      await check(page, syntheticSheet(tenant, 0, 2));
      await expect(region(page).getByTestId('staff-import-result-conflict')).toBeVisible();
      await expect(region(page).getByTestId('staff-import-submit')).toHaveCount(0);
      expect(await committedEffects()).toEqual(before);
    });

    // WP-09: "A faulty row is shown before anything is written."
    test('shows each faulty row by its line and offers no submission', async ({
      openAs,
      tenant,
    }) => {
      const page = await openAs('staff', SCREEN);
      const before = await committedEffects();
      const sheet = syntheticSheet(tenant, 1, 2, 2);
      const lines = sheet.buffer.toString('utf8').split('\r\n');
      lines[1] = lines[1].replace('2040-12-31', '31/12/2040');
      await check(page, { ...sheet, buffer: Buffer.from(lines.join('\r\n')) });
      const blocked = region(page).getByTestId('staff-import-blocked');
      await expect(blocked.getByTestId('staff-import-issue-line')).toHaveText([/ 2$/u, / 4$/u]);
      await expect(region(page).getByTestId('staff-import-submit')).toHaveCount(0);
      expect(await committedEffects()).toEqual(before);
    });

    test('recovers a lost acknowledgement by checking the outcome, with no second write', async ({
      openAs,
      tenant,
    }) => {
      const page = await openAs('staff', SCREEN);
      await check(page, syntheticSheet(tenant, 1));
      await region(page).getByTestId('staff-import-eligible').waitFor();
      const before = await committedEffects();
      let dropped = false;
      await page.route('**/*', async route => {
        if (dropped || !isAction(route.request())) return route.fallback();
        dropped = true;
        // The server completes the submission; the browser never sees its answer.
        await route.fetch();
        return route.abort('connectionreset');
      });
      await confirm(page);
      const unknown = region(page).getByTestId('staff-import-result-unknown');
      await expect(unknown).toBeVisible();
      await expect(region(page).locator('input[type="file"]')).toHaveCount(0);
      // The lost answer belongs to exactly one committed submission.
      const committed = await committedEffects();
      expect(committed).toEqual({
        ...before,
        lists: before.lists + 1,
        rows: before.rows + 1,
        receipts: before.receipts + 1,
        audits: before.audits + 1,
      });
      await unknown.getByTestId('staff-import-check-outcome').click();
      await expect(region(page).getByTestId('staff-import-result-recorded')).toBeVisible();
      expect(await committedEffects()).toEqual(committed);
    });

    test('leaves no chosen file visible when another person signs in', async ({
      openAs,
      tenant,
    }) => {
      const peer = await openAs('peer', SCREEN);
      const page = await openAs('staff', SCREEN);
      await page.bringToFront();
      const before = await committedEffects();
      const sheet = syntheticSheet(tenant, 2);
      const picker = region(page).locator('input[type="file"]');
      await expect(region(page).getByTestId('staff-import-check')).toBeEnabled();
      await picker.setInputFiles(sheet);
      await expect(picker).toHaveValue(/synthetic\.csv$/u);
      const chosen = region(page).getByTestId('staff-import-chosen-file');
      await expect(chosen).toBeVisible();
      await expect(chosen).toContainText(sheet.name);
      await expect(region(page).getByTestId('staff-import-history-row').first()).toBeVisible();
      await switchAccountAndReopenImport(page, peer, sheet.name);
      expect(await committedEffects()).toEqual(before);
    });

    test('forgets one person when another signs in under the open screen', async ({
      openAs,
      tenant,
    }) => {
      const peer = await openAs('peer', SCREEN);
      const page = await openAs('staff', SCREEN);
      await page.bringToFront();
      const before = await committedEffects();
      const sheet = syntheticSheet(tenant, 2);
      await expect(region(page).getByTestId('staff-import-history-row').first()).toBeVisible();
      await check(page, sheet);
      await expect(region(page).getByTestId('staff-import-eligible')).toBeVisible();
      await switchAccountAndReopenImport(page, peer, sheet.name);
      expect(await committedEffects()).toEqual(before);
    });

    test('refuses the first check after an account change without a tab signal', async ({
      openAs,
      tenant,
    }) => {
      const peer = await openAs('peer', SCREEN);
      const before = await committedEffects();
      const page = await openAs('staff', SCREEN);
      const sheet = syntheticSheet(tenant, 2);
      const chosen = region(page).getByTestId('staff-import-chosen-file');
      const history = region(page).getByTestId('staff-import-history-row').first();
      const checkButton = region(page).getByTestId('staff-import-check');
      await region(page).locator('input[type="file"]').setInputFiles(sheet);
      await expect(checkButton).toBeEnabled();
      await expect(history).toBeVisible();
      const marker = await accountMarker(page);
      expect(marker).toMatch(/^[a-f0-9]{24}$/u);

      let accountReads = 0;
      let importRequests = 0;
      page.on('request', request => {
        if (new URL(request.url()).pathname === '/account-tab') accountReads++;
        if (isAction(request)) importRequests++;
      });
      const importPath = new URL(page.url()).pathname;
      // Keep R5 visible while inspecting it, before its automatic refresh opens the peer's screen.
      let resumeRefresh = () => {};
      const refresh = new Promise<void>(resolve => {
        resumeRefresh = resolve;
      });
      await page.route(
        url => url.pathname === importPath,
        async route => {
          if (route.request().headers().rsc === '1' && route.request().method() === 'GET') {
            await refresh;
          }
          await route.fallback();
        }
      );
      try {
        await exchangeAccountCookies(page, peer);
        const focusAt = await page.evaluate(() => {
          window.dispatchEvent(new Event('focus'));
          return performance.now();
        });
        expect(focusAt).toBeLessThan(30_000);
        expect(await accountMarker(page)).toBe(marker);
        await expect(chosen).toBeVisible();
        await expect(chosen).toContainText(sheet.name);
        await expect(history).toBeVisible();
        expect(accountReads).toBe(0);

        await checkButton.click();
        const refused = page.getByTestId('staff-import-refused');
        await expect(refused).toBeVisible();
        await expect(refused.getByRole('button')).toHaveCount(0);
        await expect(region(page)).toHaveCount(0);
        await expect(page.locator('input[type="file"]')).toHaveCount(0);
        await expectNoPreviousImport(page, sheet.name);
        expect(await committedEffects()).toEqual(before);
        expect(accountReads).toBe(1);
        expect(importRequests).toBe(0);
        expect(await accountMarker(page)).toBe(marker);
      } finally {
        resumeRefresh();
      }
    });

    for (const width of [320, 390, 1440]) {
      test(`fits ${width} px with full-size targets and one focus path`, async ({
        openAs,
        tenant,
      }) => {
        const page = await openAs('staff', SCREEN);
        await page.setViewportSize({ width, height: 900 });
        const fits = async () => {
          const overflow = await page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement;
            return scrollWidth - clientWidth;
          });
          expect(overflow).toBeLessThanOrEqual(0);
          for (const control of await region(page).getByRole('button').all()) {
            const box = await control.boundingBox();
            expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
          }
        };
        await expect(region(page).getByTestId('staff-import-check')).toBeEnabled();
        await fits();
        await region(page).getByTestId('staff-import-template').locator('summary').click();
        await region(page).getByTestId('staff-import-check').press('Enter');
        await expect(region(page).locator('input[type="file"]')).toBeFocused();
        await check(page, syntheticSheet(tenant, 2));
        const summary = region(page).getByTestId('staff-import-eligible');
        await expect(summary.getByRole('heading', { level: 2 })).toBeFocused();
        await fits();
      });
    }

    test('keeps history and coverage to the exact assignment', async ({ openAs, tenant }) => {
      const peer = await openAs('peer', SCREEN);
      await expect(region(peer).getByTestId('staff-import-history-empty')).toBeVisible();
      const direct = await openAs('direct', SCREEN);
      const before = await committedEffects();
      await check(direct, syntheticSheet(tenant, 2));
      await expect(region(direct).getByTestId('staff-import-result-unavailable')).toBeVisible();
      const idle = await openAs('idle', SCREEN);
      await expect(region(idle).getByTestId('staff-import-no-assignment')).toBeVisible();
      expect(await committedEffects()).toEqual(before);
    });

    for (const actor of ['agent', 'decider'] as const) {
      test(`${actor} cannot open the screen`, async ({ openAs }) => {
        const page = await openAs(actor, SCREEN);
        // The refusal must be the screen's own 404, not a bounce to sign-in without a session. The
        // error boundary carries the same marker, but only the 404 names its scope.
        const boundary = page.getByTestId('not-found-page').filter({ visible: true });
        await expect(boundary).toHaveCount(1);
        await expect(boundary).toHaveAttribute('data-not-found-scope', 'locale-not-found');
        expect(new URL(page.url()).pathname).toMatch(/\/staff\/import$/u);
        await expect(page.getByTestId('staff-member-import-page')).toHaveCount(0);
        await expect(page.locator('input[type="file"]')).toHaveCount(0);
      });
    }

    test('refuses a multipart body above the transport cap', async ({ openAs, tenant }) => {
      const page = await openAs('staff', SCREEN);
      const before = await committedEffects();
      const answers: number[] = [];
      page.on('response', response => {
        if (isAction(response.request())) answers.push(response.status());
      });
      await page.route('**/*', async route => {
        const body = route.request().postDataBuffer();
        if (!isAction(route.request()) || !body?.includes('synthetic.csv')) return route.fallback();
        const at = body.indexOf('\r\n\r\n', body.indexOf('synthetic.csv')) + 4;
        const padding = Buffer.alloc(2 * 1024 * 1024 + 1, 'x');
        const postData = Buffer.concat([body.subarray(0, at), padding, body.subarray(at)]);
        return route.continue({ postData });
      });
      await check(page, syntheticSheet(tenant, 2));
      await expect(region(page).getByTestId('staff-import-result-failed')).toBeVisible();
      expect(answers.some(status => status >= 400)).toBe(true);
      expect(await committedEffects()).toEqual(before);
    });

    test('refuses visibly while the session read is unavailable', async ({ openAs, tenant }) => {
      const page = await openAs('staff', SCREEN);
      await region(page).locator('input[type="file"]').setInputFiles(syntheticSheet(tenant, 2));
      await expect(region(page).getByTestId('staff-import-check')).toBeEnabled();
      const before = await committedEffects();
      await withRefusedSessionReads(async () => {
        await region(page).getByTestId('staff-import-check').click();
        // The proxy may send the request to sign-in, or the action may fail: both end here.
        const refused = region(page).getByTestId('staff-import-result-failed');
        await expect(refused.or(page.getByTestId('auth-ready'))).toBeVisible();
        await expect(page.getByTestId('staff-import-eligible')).toHaveCount(0);
        expect(await committedEffects()).toEqual(before);
      });
      // The same request works again, so the refusal came from the session read alone.
      const again = await openAs('staff', SCREEN);
      await check(again, syntheticSheet(tenant, 2));
      await expect(region(again).getByTestId('staff-import-eligible')).toBeVisible();
      expect(await committedEffects()).toEqual(before);
    });
  });
}
