/**
 * Claim Tracking KS E2E Tests
 *
 * Tests public claim tracking and member/agent claim visibility.
 * Uses seeded data from seed-golden.ts:
 * - E2E_USERS.KS_MEMBER_TRACKING (tracking demo member)
 * - golden_ks_track_claim_001 (tracking claim)
 */
import { createHash, randomUUID } from 'node:crypto';
import { claimTrackingTokens, db, E2E_USERS, eq } from '@interdomestik/database';
import { expect, test } from '../e2e-mac/closed-services.fixture';
import { gotoApp } from './utils/navigation';

/**
 * A link of its own for each run: the seed counts from a fixed day, so its demo link
 * (demo-ks-track-token-001) has run out.
 */
async function withTrackingLink(run: (token: string) => Promise<void>, minutesLeft = 60) {
  const token = `e2e-track-${randomUUID()}`;
  const id = randomUUID();
  await db.insert(claimTrackingTokens).values({
    id,
    tenantId: E2E_USERS.KS_MEMBER_TRACKING.tenantId,
    claimId: 'golden_ks_track_claim_001',
    tokenHash: createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + minutesLeft * 60 * 1000),
  });
  try {
    await run(token);
  } finally {
    await db.delete(claimTrackingTokens).where(eq(claimTrackingTokens.id, id));
  }
}

test.describe('Claim Tracking KS without login', () => {
  // The projects bring a member's sign-in; a page that asks for one must not pass here.
  test.use({ storageState: { cookies: [], origins: [] } });
  test.beforeEach(async ({ context }) => {
    expect(await context.cookies()).toEqual([]);
  });

  test('Public tracking link shows status without login', async ({ page }, testInfo) => {
    await withTrackingLink(async token => {
      // The link that members share has no locale in its path.
      const origin = new URL(String(testInfo.project.use.baseURL)).origin;
      await gotoApp(page, `/track/${token}?lang=sq`, testInfo, {
        baseURL: origin,
        marker: 'public-tracking-card',
      });

      const statusBadge = page.getByTestId('claim-status-badge').first();
      await expect(statusBadge).toBeVisible({ timeout: 10000 });
      await expect(statusBadge).toContainText(/Vlerësim|Evaluation/i);

      // No personal data on the public page.
      const bodyText = await page.innerText('body');
      expect(bodyText).not.toContain(E2E_USERS.KS_MEMBER_TRACKING.email);
    });
  });

  test('A link that has run out shows no case', async ({ page }, testInfo) => {
    // Made like the link above, which opens; only its time is over.
    await withTrackingLink(async token => {
      const origin = new URL(String(testInfo.project.use.baseURL)).origin;
      await gotoApp(page, `/track/${token}?lang=en`, testInfo, {
        baseURL: origin,
        marker: 'domcontentloaded',
      });
      // The refusal itself: an error page has a heading and no card too.
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Link Invalid or Expired');
      await expect(page.getByTestId('public-tracking-card')).toHaveCount(0);
    }, -1);
  });
});

test.describe('Claim Tracking KS', () => {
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
