import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Staff Claims Queue MVP', () => {
  test('seeded staff can filter the actionable queue and open a claim', async ({
    staffPage: page,
  }, testInfo) => {
    await gotoApp(page, routes.staffClaims(testInfo), testInfo, {
      marker: 'staff-page-ready',
    });

    await expect(page.getByTestId('staff-claims-filters').filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId('staff-claims-queue').filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId('staff-claims-row').first()).toBeVisible();
    await expect(page.getByTestId('staff-claims-view').first()).toBeVisible();

    const firstTitle = (await page.getByTestId('staff-claim-title').first().textContent())?.trim();
    expect(firstTitle).toBeTruthy();
    if (!firstTitle) {
      throw new Error('Expected the seeded staff queue to expose a claim title.');
    }

    await page.getByTestId('staff-claims-search-input').filter({ visible: true }).fill(firstTitle);
    await page.getByTestId('staff-claims-search-submit').filter({ visible: true }).click();

    await expect(page).toHaveURL(/\/staff\/claims\?search=/);
    expect(new URL(page.url()).searchParams.get('search')).toBe(firstTitle);
    await expect(
      page.getByTestId('staff-claims-search-input').filter({ visible: true })
    ).toHaveValue(firstTitle);
    await expect(page.getByTestId('staff-claims-row').filter({ visible: true })).toHaveCount(1);
    await expect(page.getByTestId('staff-claim-title').filter({ visible: true })).toHaveText([
      firstTitle,
    ]);

    const cookieBanner = page.getByTestId('cookie-consent-banner');
    if (await cookieBanner.isVisible().catch(() => false)) {
      await page.getByTestId('cookie-consent-decline').click();
      await expect(cookieBanner).toHaveCount(0);
    }

    await page.getByTestId('staff-claims-view').first().click();
    await expect(page).toHaveURL(/\/staff\/claims\/[^/]+$/);
    await expect(
      page.getByTestId('staff-claim-detail-ready').filter({ visible: true })
    ).toBeVisible();
  });
});
