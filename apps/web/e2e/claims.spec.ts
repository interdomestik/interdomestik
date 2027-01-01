import { E2E_CASE_FIXTURES } from '@interdomestik/database';
import mkClaims from '../src/messages/mk/claims.json';
import sqClaims from '../src/messages/sq/claims.json';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { settledRegion } from './utils/settled-region';

function visibleIntake(page: Page) {
  return page.locator('[data-testid="claim-draft-intake"]:visible').first();
}

async function dismissCookieConsent(page: Page) {
  const banner = page.getByTestId('cookie-consent-banner');
  if (!(await banner.isVisible().catch(() => false))) return;
  await page.getByTestId('cookie-consent-accept').first().click();
  await expect(banner).toHaveCount(0);
}

test.describe('Claims Flow', () => {
  test.describe('Public Access', () => {
    test('should redirect to login when accessing claims without auth', async ({
      page,
    }, testInfo) => {
      await page.context().clearCookies();
      await gotoApp(page, routes.memberClaims(), testInfo);
      await page.waitForURL(/.*login.*/);
      expect(page.url()).toMatch(/login/);
    });

    test('should redirect to login when accessing new claim without auth', async ({
      page,
    }, testInfo) => {
      await page.context().clearCookies();
      await gotoApp(page, routes.memberNewClaim(), testInfo);
      await page.waitForURL(/.*login.*/);
      expect(page.url()).toMatch(/login/);
    });
  });

  test.describe('Claim Draft Intake', () => {
    test('shows a signed-in member the dormant intake without the no-account notice', async ({
      authenticatedPage,
    }, testInfo) => {
      await gotoApp(authenticatedPage, routes.memberNewClaim(), testInfo);
      const intake = visibleIntake(authenticatedPage);

      await expect(intake).toBeVisible();
      await expect(
        intake.getByTestId('claim-draft-main-panel').filter({ visible: true })
      ).toBeVisible();
      await expect(intake.getByTestId('claim-draft-account-context')).toHaveCount(0);
      await expect(intake.getByTestId('claim-draft-submit-disabled')).toHaveCount(0);
    });

    test('shows supported categories and disables injury', async ({
      authenticatedPage,
    }, testInfo) => {
      await gotoApp(authenticatedPage, routes.memberNewClaim(), testInfo);
      const intake = visibleIntake(authenticatedPage);

      await expect(intake.getByTestId('claim-draft-category-vehicle')).toBeEnabled();
      await expect(intake.getByTestId('claim-draft-category-property')).toBeEnabled();
      await expect(intake.getByTestId('claim-draft-category-injury')).toHaveCount(0);
    });

    test('requires a supported category before details', async ({
      authenticatedPage,
    }, testInfo) => {
      await gotoApp(authenticatedPage, routes.memberNewClaim(), testInfo);
      await dismissCookieConsent(authenticatedPage);
      const intake = visibleIntake(authenticatedPage);

      await intake.getByTestId('claim-draft-category-continue').click();
      await expect(intake.getByRole('alert')).toBeVisible();
      await expect(intake.locator('textarea')).toHaveCount(0);
    });
  });

  test.describe('Claims List', () => {
    test('should display claims list for authenticated user', async ({
      authenticatedPage,
    }, testInfo) => {
      await gotoApp(authenticatedPage, routes.memberClaims(), testInfo);

      await expect(
        authenticatedPage.getByTestId('page-title').filter({ visible: true })
      ).toBeVisible();
    });

    test('should have link to create new claim', async ({ authenticatedPage }, testInfo) => {
      await gotoApp(authenticatedPage, routes.memberClaims(), testInfo);

      const newClaimLink = authenticatedPage
        .getByTestId('create-claim-button')
        .filter({ visible: true });
      await expect(newClaimLink).toBeVisible();
    });
  });

  test.describe('Claim Detail', () => {
    test('should display claim details', async ({ authenticatedPage }, testInfo) => {
      await gotoApp(authenticatedPage, routes.memberClaims(), testInfo);

      const claimLink = authenticatedPage.locator('tbody tr a').first();
      await expect(claimLink).toBeVisible();

      const href = await claimLink.getAttribute('href');
      expect(href).toBeTruthy();

      await gotoApp(authenticatedPage, href!, testInfo);
      await authenticatedPage.waitForLoadState('domcontentloaded');

      await expect(
        authenticatedPage.locator('[data-testid="claim-title"], h1, h2').first()
      ).toBeVisible();
    });

    test('should show claim status', async ({ authenticatedPage }, testInfo) => {
      const isMk = routes.getLocale(testInfo) === 'mk';
      const claimId = isMk
        ? E2E_CASE_FIXTURES.MK_FOREIGN_TENANT.id
        : E2E_CASE_FIXTURES.KS_ANCHOR.id;
      const copy = (isMk ? mkClaims : sqClaims).claims.memberCase.phase;
      await gotoApp(authenticatedPage, routes.memberClaimDetail(claimId, testInfo), testInfo, {
        marker: 'member-claim-detail-page',
      });
      const detail = await settledRegion(authenticatedPage, 'member-claim-detail-page');
      const head = detail.getByTestId('member-claim-head');
      const phase = head.getByTestId('case-phase-current');
      const turn = head.getByTestId('member-case-hero').getByTestId('member-claim-turn');
      await expect(phase).toBeVisible();
      await expect(phase).toHaveText(copy.sent);
      await expect(turn).toBeVisible();
      await expect(turn).toHaveText(copy.office);
    });

    test('should show claim timeline', async ({ authenticatedPage }, testInfo) => {
      await gotoApp(authenticatedPage, routes.memberClaims(), testInfo);
      const claimLink = authenticatedPage.locator('tbody tr a').first();
      await claimLink.click();
      await authenticatedPage.waitForLoadState('domcontentloaded');
    });
  });

  test.describe('Categories', () => {
    const categories = ['vehicle', 'property'] as const;

    for (const category of categories) {
      test(`should support ${category} category`, async ({ authenticatedPage }, testInfo) => {
        await gotoApp(authenticatedPage, routes.memberNewClaim(), testInfo);
        await dismissCookieConsent(authenticatedPage);
        const intake = visibleIntake(authenticatedPage);

        await intake.getByTestId(`claim-draft-category-${category}`).click();
        await intake.getByTestId('claim-draft-category-continue').click();
        await expect(intake.locator('textarea')).toBeVisible();
        await expect(intake.getByTestId('claim-draft-submit-disabled')).toHaveCount(0);
      });
    }
  });

  test.describe('Accessibility', () => {
    test('should have proper heading structure on claims page', async ({ page }, testInfo) => {
      await page.context().clearCookies();
      await gotoApp(page, routes.login(), testInfo);

      const headings = await page.locator('h1, h2, h3').all();
      expect(headings.length).toBeGreaterThan(0);
    });

    test('should have accessible form labels', async ({ page }, testInfo) => {
      await page.context().clearCookies();
      await gotoApp(page, routes.login(), testInfo);
      const emailInput = page.locator('input[name="email"], input[type="email"]');
      const hasLabel = await emailInput.evaluate((el: HTMLInputElement) => {
        const ariaLabel = el.getAttribute('aria-label');
        const ariaLabelledBy = el.getAttribute('aria-labelledby');
        const id = el.id;
        const hasAssociatedLabel = id && document.querySelector(`label[for="${id}"]`);

        return !!(ariaLabel || ariaLabelledBy || hasAssociatedLabel || el.closest('label'));
      });

      expect(hasLabel).toBeTruthy();
    });

    test('should support keyboard navigation', async ({ page }, testInfo) => {
      await page.context().clearCookies();
      await gotoApp(page, routes.login(), testInfo);
      const emailInput = page.locator('input[name="email"], input[type="email"]');
      await expect(emailInput).toBeVisible();
      await emailInput.focus();
      await expect(emailInput).toBeFocused();
    });
  });
});
