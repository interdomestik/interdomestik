import type { Page } from '@playwright/test';
import { ACCOUNT_TAB_MARKER } from '../../../src/lib/account-tab-browser';

/** Everything in the browser's lasting store but the opaque mark of the present account. */
export async function storedBesideAccountMark(page: Page): Promise<string[]> {
  const entries = await page.evaluate(() => Object.entries(localStorage));
  return entries
    .filter(
      ([key, value]) =>
        key !== ACCOUNT_TAB_MARKER || !/^(?:[a-f0-9]{24}|out:[0-9a-f-]{36})$/.test(value)
    )
    .map(([key]) => key);
}
