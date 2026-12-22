import type { Page } from '@playwright/test';
import {
  committedEffects,
  expect,
  managedRun,
  syntheticSheet,
  test,
  withoutFixtureTransport,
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
      await expect(page.getByTestId('staff-member-import-page')).toHaveCount(1);
      await expect(region(page).getByTestId('staff-import-history-empty')).toBeVisible();
      const before = await committedEffects();
      await check(page, syntheticSheet(tenant, 0, 6));
      const summary = region(page).getByTestId('staff-import-eligible');
      await expect(summary.getByRole('heading', { level: 2 })).toBeFocused();
      await expect(summary.getByRole('row')).toHaveCount(3);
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

    test('recovers a lost acknowledgement by checking the outcome, with no second write', async ({
      openAs,
      tenant,
    }) => {
      const page = await openAs('staff', SCREEN);
      await check(page, syntheticSheet(tenant, 1));
      await region(page).getByTestId('staff-import-eligible').waitFor();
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
      const committed = await committedEffects();
      await unknown.getByTestId('staff-import-check-outcome').click();
      await expect(region(page).getByTestId('staff-import-result-recorded')).toBeVisible();
      expect(await committedEffects()).toEqual(committed);
    });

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

    test('fails closed while the fixture transport is unavailable', async ({ openAs, tenant }) => {
      const page = await openAs('staff', SCREEN);
      await region(page).waitFor();
      const before = await committedEffects();
      await withoutFixtureTransport(async () => {
        await check(page, syntheticSheet(tenant, 2));
        await expect(region(page).getByTestId('staff-import-eligible')).toHaveCount(0);
        await expect(region(page).getByTestId('staff-import-pending')).toHaveCount(0);
      });
      expect(await committedEffects()).toEqual(before);
    });
  });
}
