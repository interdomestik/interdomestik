import { isAction, region } from './staff-member-import-refusal.fixture';
import { check, SCREEN } from './staff-member-import-check.fixture';
import { committedEffects, expect, syntheticSheet, test } from './wp18-member-import.fixture';

export function staffImportAccessCases() {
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
    await page.route('**/*', route => {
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
}
