import type { Request } from '@playwright/test';
import { isAction, region } from './staff-member-import-refusal.fixture';
import { check, SCREEN } from './staff-member-import-check.fixture';
import {
  committedEffects,
  expect,
  syntheticSheet,
  test,
  withRefusedSessionReads,
} from './wp18-member-import.fixture';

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

  test('refuses visibly while the session read is unavailable', async ({ openAs, tenant }) => {
    const page = await openAs('staff', SCREEN);
    const screen = region(page);
    const sheet = syntheticSheet(tenant, 2);
    const checkButton = screen.getByTestId('staff-import-check');
    const notice = screen.getByTestId('staff-import-account-notice');
    await screen.locator('input[type="file"]').setInputFiles(sheet);
    const before = await committedEffects();
    const requests: Request[] = [];
    page.on('request', request => requests.push(request));
    await withRefusedSessionReads(async () => {
      await checkButton.click();
      await expect(notice).toBeVisible();
      const message = await notice.innerText();
      await expect(page.getByRole('status').filter({ hasText: message })).toHaveCount(1);
      await expect(notice.getByRole('button')).toHaveCount(0);
      await expect(checkButton).toBeEnabled();
      await expect(
        screen.getByTestId('staff-import-chosen-file').filter({ hasText: sheet.name })
      ).toBeVisible();
      await expect(page.getByTestId('staff-import-eligible')).toHaveCount(0);
      expect(await committedEffects()).toEqual(before);
      expect(requests.filter(isAction)).toHaveLength(0);
    });
    await checkButton.click();
    await expect(screen.getByTestId('staff-import-eligible')).toBeVisible();
    await expect(notice).toHaveCount(0);
    expect(await committedEffects()).toEqual(before);
    expect(requests.filter(isAction)).toHaveLength(1);
  });
}
