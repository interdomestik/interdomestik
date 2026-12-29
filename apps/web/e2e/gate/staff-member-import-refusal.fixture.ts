import type { Page } from '@playwright/test';
import {
  accountMarker,
  exchangeAccountCookies,
  expectNoPreviousImport,
} from './staff-member-import-switch.fixture';
import {
  committedEffects,
  expect,
  type Effects,
  type syntheticSheet,
} from './wp18-member-import.fixture';

export const region = (page: Page) => page.getByRole('main').getByTestId('staff-member-import');
export const isAction = (request: { method(): string; headers(): Record<string, string> }) =>
  request.method() === 'POST' && 'next-action' in request.headers();

export async function expectFirstCheckRefusedAfterAccountChange(
  page: Page,
  peer: Page,
  sheet: ReturnType<typeof syntheticSheet>,
  before: Effects
) {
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
}
