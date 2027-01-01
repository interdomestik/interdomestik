/**
 * Admin Claims V2 Smoke Tests
 *
 * Verifies new columns, filtering, and assignment logic.
 */

import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { settledRegion } from './utils/settled-region';

/** Waits until the streamed list shows cards or its empty state, and says which one it is. */
async function listIsEmpty(page: Page): Promise<boolean> {
  const cards = page.getByTestId('claim-operational-card').filter({ visible: true });
  const empty = page.getByTestId('ops-table-empty').filter({ visible: true });
  await expect(cards.first().or(empty.first())).toBeVisible({ timeout: 15000 });
  return (await cards.count()) === 0;
}

test.describe('Admin Claims V2', () => {
  test.beforeEach(async ({ adminPage }, testInfo) => {
    // Diagnostics: Console & Network (with noise filtering)
    adminPage.on('console', msg => {
      const text = msg.text();
      // Filter out standard React/Next.js dev noise
      if (
        text.includes('React DevTools') ||
        text.includes('[HMR]') ||
        text.includes('[Fast Refresh]')
      ) {
        return;
      }
      console.log(`[BROWSER]: ${text}`);
    });

    // adminPage is already authenticated by fixture; navigate to claims list explicitly.
    await gotoApp(adminPage, `${routes.adminClaims(testInfo)}?view=list`, testInfo, {
      marker: 'page-ready',
    });
    await expect(adminPage).toHaveURL(/\/admin\/claims/, { timeout: 15000 });
  });

  test('1. UI: Table has new columns and filters', async ({ adminPage }) => {
    // Verify Filters UI
    // Verify Filters UI with longer timeout for slow loads
    await expect(
      adminPage.getByTestId('admin-claims-v2-ready').filter({ visible: true })
    ).toBeVisible({ timeout: 30000 });

    // Verify list renders (cards) or shows the empty state.
    const cards = adminPage.getByTestId('claim-operational-card');
    const empty = adminPage.getByTestId('ops-table-empty');
    await expect(cards.first().or(empty.first())).toBeVisible({ timeout: 10000 });
  });

  test('2. Filters: Assignment Toggle works', async ({ adminPage }) => {
    const assignment = adminPage.getByTestId('assigned-filter').filter({ visible: true });
    await assignment.selectOption('unassigned');
    await expect(adminPage).toHaveURL(/assigned=unassigned/, { timeout: 15000 });

    // Check list updates (cards) or empty state.
    const cards = adminPage.getByTestId('claim-operational-card');
    const empty = adminPage.getByTestId('ops-table-empty');
    await expect(cards.first().or(empty.first())).toBeVisible({ timeout: 10000 });
  });

  test('3. Filters: Status Chips toggle state', async ({ adminPage }) => {
    // Some builds treat "active" as the default view and may not encode it in the URL.
    // Prove wiring by switching to a different tab, then back, and asserting URL changes.

    const draftStatus = adminPage.getByTestId('claims-tab-draft').filter({ visible: true });
    await draftStatus.scrollIntoViewIfNeeded();
    await adminPage.evaluate(() => window.scrollBy(0, -100)); // Clear sticky header
    await draftStatus.click({ force: true });
    await expect(adminPage).toHaveURL(/status=draft/, { timeout: 15000 });

    const activeStatus = adminPage.getByTestId('claims-tab-active').filter({ visible: true });
    await activeStatus.scrollIntoViewIfNeeded();
    await adminPage.evaluate(() => window.scrollBy(0, -100)); // Clear sticky header
    await activeStatus.click({ force: true });

    // Ensure we actually left the draft view.
    await expect.poll(() => adminPage.url(), { timeout: 15000 }).not.toMatch(/status=draft/);

    // List should still render (cards) or show the empty state.
    const cards = adminPage.getByTestId('claim-operational-card');
    const empty = adminPage.getByTestId('ops-table-empty');
    await expect(cards.first().or(empty.first())).toBeVisible({ timeout: 10000 });
  });

  test('4. Phase 2.5: OperationalCard structure exists', async ({ adminPage }) => {
    await adminPage.setViewportSize({ width: 1280, height: 900 });
    // If there are no operational claims for this tenant, assert empty state and exit.
    const cards = adminPage.getByTestId('claim-operational-card');
    if (await listIsEmpty(adminPage)) return;

    await expect(cards.first()).toBeVisible({ timeout: 15000 });

    // 4a. StateSpine exists within the card
    const stateSpine = adminPage.getByTestId('state-spine');
    await expect(stateSpine.first()).toBeVisible();

    // 4b. StateSpine has responsive min-width (96px min)
    const spineBox = await stateSpine.first().boundingBox();
    expect(spineBox?.width).toBeGreaterThanOrEqual(96);

    // 4c. OwnerDirective exists (one of the directive variants)
    const directive = adminPage.locator('[data-testid^="owner-directive-"]');
    await expect(directive.first()).toBeVisible();

    // 4d. Claim metadata exists
    await expect(adminPage.getByTestId('claim-metadata').first()).toBeVisible();
  });

  test('5. Design standard 1.0: the case comes first, then its next step', async ({
    adminPage,
  }) => {
    await adminPage.setViewportSize({ width: 1280, height: 900 });
    const cards = adminPage.getByTestId('claim-operational-card');
    if (await listIsEmpty(adminPage)) return;

    const card = cards.first();
    await expect(card).toBeVisible({ timeout: 15000 });

    // On a computer the step stands in the column after the case
    const directive = card.locator('[data-testid^="owner-directive-"]');
    const identity = card.getByTestId('claim-identity');

    const directiveBox = await directive.boundingBox();
    const identityBox = await identity.boundingBox();

    expect(directiveBox?.x).toBeGreaterThan(identityBox!.x);
  });

  test('6. Phase 2.5: View button accessibility and navigation', async ({ adminPage }) => {
    if (await listIsEmpty(adminPage)) return;

    const row = adminPage.getByTestId('claim-operational-card').filter({ visible: true }).first();
    const link = row.getByTestId('view-claim');
    await expect(link).toBeVisible({ timeout: 15000 });
    // 6a. The link is named by the case
    await expect(link).toHaveAccessibleName(/\S/u);

    // 6b. Its target is the whole row, at least 44x44: whatever stands at a point is that link
    await row.scrollIntoViewIfNeeded();
    const box = (await row.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const isLinkEverywhere = await row.evaluate(element => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const target = element.querySelector('[data-testid="view-claim"]');
      return [
        [8, 8],
        [width / 2, height / 2],
        [width - 8, height - 8],
      ].every(([x, y]) => document.elementFromPoint(left + x, top + y)?.closest('a') === target);
    });
    expect(isLinkEverywhere).toBe(true);

    // 6c. A click far from the words opens the case
    await adminPage.mouse.click(box.x + box.width - 8, box.y + box.height - 8);
    // Claim IDs can contain letters, numbers, underscores, hyphens
    await expect(adminPage).toHaveURL(/\/admin\/claims\/[\w-]+/, { timeout: 10000 });
  });

  test('7. Phase 2.5: No i18n missing key warnings in console', async ({ adminPage }) => {
    // Collect console warnings
    const missingKeyWarnings: string[] = [];
    adminPage.on('console', msg => {
      if (
        ['error', 'warning'].includes(msg.type()) &&
        (msg.text().includes('MISSING_MESSAGE') || msg.text().includes('missing key'))
      ) {
        missingKeyWarnings.push(msg.text());
      }
    });

    // Navigate to claims page (fresh load)
    await adminPage.reload({ waitUntil: 'domcontentloaded' });

    await settledRegion(adminPage, 'admin-claims-v2-ready');
    // Assert no missing key warnings
    expect(missingKeyWarnings).toHaveLength(0);
  });

  test('8. Phase 2.6.1: Two-part directive DOM structure', async ({ adminPage }) => {
    // The nightly tenant has seeded claims.
    await adminPage.setViewportSize({ width: 1280, height: 900 });
    const region = await settledRegion(adminPage, 'admin-claims-v2-ready');
    const cards = region.getByTestId('claim-operational-card').filter({ visible: true });
    await expect(cards.first()).toBeVisible({ timeout: 15000 });

    const visibleCards = (await cards.all()).slice(0, 5);
    await Promise.all(
      visibleCards.map(async card => {
        await expect(card.locator('[data-testid^="primary-directive"]')).toHaveCount(1);
        const turnBadge = card.locator('[data-office-column="turn"] [data-slot="status"]');
        expect(await turnBadge.count()).toBeLessThanOrEqual(1);

        // Read both positions from the same painted row during one retryable sample.
        await expect
          .poll(() =>
            card.evaluate(row => {
              const title = row.querySelector('[data-testid="claim-identity"]');
              const directive = row.querySelector('[data-testid^="primary-directive"]');
              if (!title?.getClientRects().length || !directive?.getClientRects().length)
                return null;
              return directive.getBoundingClientRect().x - title.getBoundingClientRect().x;
            })
          )
          .toBeGreaterThan(0);
      })
    );
  });
  test.fixme('9. Phase 2.7: Assignment Flow updates KPIs', async ({ adminPage }) => {
    const unassignedFilter = adminPage
      .locator('button', { hasText: /pacaktuar|pa caktuar/i })
      .first();
    const myClaimsFilter = adminPage.locator('button', { hasText: /për mua/i }).first();

    // Wait for validation - ensure filters exist
    await expect(unassignedFilter).toBeVisible();
    await expect(myClaimsFilter).toBeVisible();

    // 2. Identify target claim (Capture ID/Number)
    await unassignedFilter.click();

    const cards = adminPage.getByTestId('claim-operational-card');
    const empty = adminPage.getByTestId('ops-table-empty');
    await expect(cards.first().or(empty.first())).toBeVisible({ timeout: 15000 });

    // Find a card that definitely has an "Assign owner" badge
    const card = adminPage
      .locator('[data-testid="claim-operational-card"]', {
        has: adminPage.getByTestId('unassigned-badge'),
      })
      .first();

    // Capture the claim number text (e.g. "CLM-2024-...")
    const claimNumberEl = card.getByTestId('claim-identity');
    await expect(claimNumberEl).toBeVisible();
    const claimNumberText = (await claimNumberEl.innerText()).split('\n')[0].trim(); // Assuming "Title \n Number" or similar

    console.log('Testing Assignment on Claim:', claimNumberText);

    // View claim
    await card.getByTestId('view-claim').click();
    await expect(adminPage).toHaveURL(/\/admin\/claims\/[\w-]+/, { timeout: 15000 });

    // 3. Assign to self (Me)
    const assignBtn = adminPage.locator('button', { hasText: /Më cakto mua/i });
    await expect(assignBtn).toBeVisible();
    await assignBtn.click();

    // 4. Verify Success (UI update)
    await expect(adminPage.getByText('Veprimi u krye')).toBeVisible();
    await expect(assignBtn).not.toBeVisible();

    // 5. Verify via List search (DB Truth Proxy)
    // Go back to list
    await adminPage.getByRole('link', { name: 'Rastet' }).click();
    await expect(adminPage).toHaveURL(/\/admin\/claims/, { timeout: 15000 });

    // Search for the specific claim we just assigned
    // This isolates our verification from other parallel tests
    const searchInput = adminPage.locator('input[placeholder*="Kërko"]'); // "Kërko..."
    await searchInput.fill(claimNumberText);
    await searchInput.press('Enter');
    await expect(cards.first().or(empty.first())).toBeVisible({ timeout: 15000 });

    // 6. Assert Badge is GONE for this specific claim
    const targetCard = adminPage.locator('[data-testid="claim-operational-card"]').first();
    await expect(targetCard).toBeVisible();

    // Should NOT have unassigned badge
    const badge = targetCard.getByTestId('unassigned-badge');
    await expect(badge).toHaveCount(0);

    console.log('Verified: Claim', claimNumberText, 'no longer has unassigned badge.');
  });
});
