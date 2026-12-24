import { expect, type Page } from '@playwright/test';

/** Declines the cookies when this visitor has not chosen yet, so that the box covers nothing. */
export async function declineCookies(page: Page) {
  const choice = await page.evaluate(() => localStorage.getItem('interdomestik_cookie_consent_v1'));
  if (!choice) await page.getByTestId('cookie-consent-decline').click();
  await expect(page.getByTestId('cookie-consent-banner')).toHaveCount(0);
}
