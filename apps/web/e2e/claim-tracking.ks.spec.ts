/**
 * Claim Tracking KS E2E Tests
 *
 * Tests public claim tracking and member/agent claim visibility.
 * Uses seeded data from seed-golden.ts:
 * - E2E_USERS.KS_MEMBER_TRACKING (tracking demo member)
 * - golden_ks_track_claim_001 (tracking claim)
 * - demo-ks-track-token-001 (public tracking token)
 */
import { E2E_USERS } from '@interdomestik/database';
import { expect, test } from '../e2e-mac/closed-services.fixture';
import { gotoApp } from './utils/navigation';

const TOKENS = {
  PUBLIC_DEMO: 'demo-ks-track-token-001',
};

test.describe('Claim Tracking KS', () => {
  test('Public tracking link shows status without login', async ({ page }, testInfo) => {
    // 1. Visit public link (no login required)
    // The link that members share has no locale in its path.
    const origin = new URL(String(testInfo.project.use.baseURL)).origin;
    await gotoApp(page, `/track/${TOKENS.PUBLIC_DEMO}?lang=sq`, testInfo, {
      baseURL: origin,
      marker: 'public-tracking-card',
    });

    // 2. Assert Public Card renders
    const publicCard = page.getByTestId('public-tracking-card');
    await expect(publicCard).toBeVisible({ timeout: 10000 });

    // 3. Assert Status Badge is visible (status is 'evaluation' = 'Vlerësim' in Albanian)
    const statusBadge = page.getByTestId('claim-status-badge').first();
    await expect(statusBadge).toBeVisible({ timeout: 10000 });
    await expect(statusBadge).toContainText(/Vlerësim|Evaluation/i);

    // 4. Assert No PII (email should not be visible)
    const bodyText = await page.innerText('body');
    expect(bodyText).not.toContain(E2E_USERS.KS_MEMBER_TRACKING.email);
  });

  test('Authenticated member can view their claims list', async ({
    authenticatedPage: page,
  }, testInfo) => {
    // Using the standard KS member from fixtures (E2E_USERS.KS_MEMBER)
    // Navigate to member claims page
    await gotoApp(page, '/member/claims', testInfo);
    await page.waitForLoadState('domcontentloaded');

    // Verify we're on the claims page
    await expect(page).toHaveURL(/\/member\/claims/);

    // Page should load without errors - verify main content
    const mainContent = page.locator('main').first();
    await expect(mainContent).toBeVisible();
  });

  test('Agent has no claims workspace', async ({ agentPage: page }, testInfo) => {
    // The agent portal has no claim views (owner decision 2026-12-08); the retired URL lands on
    // the agent workspace hub.
    await gotoApp(page, '/agent/workspace/claims', testInfo, { marker: 'agent-pro-shell' });
    await expect(page).toHaveURL(url => url.pathname.endsWith('/agent/workspace'));
    await expect(page.getByTestId('agent-claims-pro-page')).toHaveCount(0);
    await expect(page.getByTestId('ops-table')).toHaveCount(0);
  });
});
