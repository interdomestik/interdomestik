import { db, eq, sql, supportHandoffs } from '@interdomestik/database';
import { expect, type Locator, type Page } from '@playwright/test';

/**
 * A search while a close is on its way: the document stays, and the refusal that arrives later is
 * shown with the typed reason although the row is no longer listed.
 */
export async function expectPendingCloseSurvivesSearch(page: Page, row: Locator, subject: string) {
  const reason = 'Typed before the search';
  // A colleague's change makes the version on the screen stale.
  await db
    .update(supportHandoffs)
    .set({ lifecycleVersion: sql`${supportHandoffs.lifecycleVersion} + 1` })
    .where(eq(supportHandoffs.subject, subject));
  await expect(row.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 15000 });

  let release: () => void = () => undefined;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  const address = (url: URL) => url.pathname.endsWith('/staff/support-handoffs');
  await page.route(address, async route => {
    const request = route.request();
    if (request.method() === 'POST' && request.headers()['next-action']) await held;
    await route.continue();
  });

  try {
    await page.evaluate(() => document.documentElement.setAttribute('data-same-document', 'yes'));
    await row.getByTestId('staff-support-handoff-close-reason').fill(reason);
    const sent = page.waitForRequest(request => Boolean(request.headers()['next-action']));
    await row.getByTestId('staff-support-handoff-close').click();
    await sent;

    const other = `no match ${Date.now()}`;
    await page.getByTestId('staff-support-handoffs-search-input').fill(other);
    await page.getByTestId('staff-support-handoffs-search-submit').click();
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('search') === other && url.searchParams.get('status') === 'accepted',
      { timeout: 15000 }
    );
    await expect(page.getByTestId('staff-support-handoffs-empty')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('html')).toHaveAttribute('data-same-document', 'yes');

    release();
    const outcome = page.getByTestId('staff-support-handoff-outcome');
    await expect(outcome.getByRole('alert')).toContainText(subject, { timeout: 15000 });
    await expect(outcome.getByTestId('staff-support-handoff-kept-text')).toHaveValue(reason);
  } finally {
    release();
    await page.unroute(address);
  }
}
