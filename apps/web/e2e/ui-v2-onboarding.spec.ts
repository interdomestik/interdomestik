import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import en from '../src/messages/en/dashboard.json';
import mk from '../src/messages/mk/dashboard.json';
import sq from '../src/messages/sq/dashboard.json';
import sr from '../src/messages/sr/dashboard.json';

const CATALOGS = { de: sq, en, hr: sq, mk, sq, sr } as const;

test.describe('Member portal intake', () => {
  test('keeps portal regions and routes', async ({ authenticatedPage: page }, testInfo) => {
    await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'member-dashboard-ready' });

    const portal = page.getByTestId('role-shell').getByTestId('member-dashboard-ready');
    const copy = CATALOGS[routes.getLocale(testInfo)].dashboard.portal;
    await expect(portal.getByRole('heading', { level: 1 })).toContainText(
      copy.home.greeting.split('{name}')[0]!.trim()
    );
    const summary = portal
      .getByTestId('member-home-more')
      .locator('summary')
      .filter({ visible: true });
    await expect(summary).toHaveCount(1);
    await summary.click();
    await expect(portal.locator(`a[href="/${routes.getLocale(testInfo)}/help-now"]`)).toBeVisible();
    await expect(portal.locator('section[aria-label]').nth(1)).toHaveAccessibleName(
      copy.regions.actions.label
    );
  });

  test('reaches dormant claim intake', async ({ authenticatedPage: page }, testInfo) => {
    await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'member-dashboard-ready' });

    const portal = page.getByTestId('role-shell').getByTestId('member-dashboard-ready');
    const summary = portal
      .getByTestId('member-home-more')
      .locator('summary')
      .filter({ visible: true });
    await expect(summary).toHaveCount(1);
    await summary.click();
    const actions = portal.getByTestId('member-start');
    const caseAction = actions.getByRole('link').first();
    await expect(caseAction).toBeVisible();
    const caseHref = await caseAction.getAttribute('href');
    if (!caseHref) throw new Error('Expected the Actions region link to have an href');
    await caseAction.click();
    await expect(page).toHaveURL(new URL(caseHref, page.url()).pathname);

    const memberClaims = routes.memberClaims(testInfo);
    const claimsNav = page.locator(`a[href="${memberClaims}"]:visible`).first();
    await expect(claimsNav).toBeVisible();
    await claimsNav.click();
    await expect(page).toHaveURL(new URL(memberClaims, page.url()).pathname);
    await expect(page.getByTestId('page-title').filter({ visible: true })).toBeVisible();

    const memberNewClaim = routes.memberNewClaim(testInfo);
    const newClaimCta = page.getByTestId('create-claim-button').filter({ visible: true });
    await expect(newClaimCta).toHaveAttribute('href', memberNewClaim);
    await newClaimCta.click();
    await expect(page).toHaveURL(new URL(memberNewClaim, page.url()).pathname);
    await expect(page.getByTestId('new-claim-page-ready').filter({ visible: true })).toBeVisible();
    const cookieBanner = page.getByTestId('cookie-consent-banner');
    if (await cookieBanner.isVisible().catch(() => false)) {
      await page.getByTestId('cookie-consent-accept').click();
      await expect(cookieBanner).toHaveCount(0);
    }
    const intake = page.locator('[data-testid="claim-draft-intake"]:visible').first();
    await expect(intake).toBeVisible();
    await expect(intake.getByTestId('claim-draft-category-vehicle')).toBeEnabled();
    await expect(intake.getByTestId('claim-draft-category-injury')).toHaveCount(0);
    await intake.getByTestId('claim-draft-category-vehicle').click();
    await intake.getByTestId('claim-draft-category-continue').click();
    const panel = intake.getByTestId('claim-draft-main-panel');
    await panel.locator('select').nth(0).selectOption('collision');
    await panel.locator('input[type="date"]').fill('2026-07-21');
    await panel.locator('input[type="text"]').fill('Mapped UI V2 retirement proof');
    await panel.locator('select').nth(1).selectOption('repair');
    await panel.locator('textarea').fill('Dormant intake stays preparation-only.');
    await panel.locator('button').last().click();

    await expect(
      intake.getByTestId('claim-draft-dormant-preview').filter({ visible: true })
    ).toBeVisible();
    const submit = intake.getByTestId('claim-draft-submit-disabled');
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAttribute('aria-describedby', 'claim-draft-submit-explanation');
    await submit.evaluate(element => (element as HTMLButtonElement).click());
    await expect(page.getByTestId('claim-created-success')).toHaveCount(0);
    await expect(page).toHaveURL(/\/member\/claims\/new/);
  });
});
