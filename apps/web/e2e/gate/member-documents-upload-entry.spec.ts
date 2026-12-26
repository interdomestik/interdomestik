import { expect, test } from '../fixtures/auth.fixture';
import { uploadStep } from '../utils/member-upload';
import { gotoApp } from '../utils/navigation';

test.describe('Member Documents Upload Entry', () => {
  test('member documents page shows upload entry per claim card', async ({
    authenticatedPage: page,
  }, testInfo) => {
    await gotoApp(page, '/member/documents', testInfo, { marker: 'member-documents-page-ready' });

    // Navigation can keep an earlier render hidden in the DOM; only the visible page counts.
    const claimCards = page
      .locator('[data-testid^="member-documents-claim-"]')
      .filter({ visible: true });
    const emptyState = page.getByTestId('member-documents-create-claim');

    await expect
      .poll(
        async () => {
          const cardCount = await claimCards.count();
          if (cardCount > 0) return true;
          return emptyState.isVisible();
        },
        { timeout: 10000 }
      )
      .toBe(true);

    const cardCount = await claimCards.count();

    if (cardCount === 0) {
      await expect(emptyState).toBeVisible();
      return;
    }

    const uploadActions = page
      .locator('[data-testid^="member-documents-upload-"]')
      .filter({ visible: true });
    await expect(uploadActions.first()).toBeVisible();
    await expect(uploadActions).toHaveCount(cardCount);

    // The entry leads to the upload page of its own case, where nothing is chosen yet.
    const entry = uploadActions.first();
    const href = await entry.getAttribute('href');
    expect(href).toMatch(/\/member\/claims\/[^/]+\/upload(\?request=[0-9a-f-]+)?$/);
    await entry.click();
    await expect(uploadStep(page, 'choose')).toBeVisible();
    expect(page.url()).toContain(href!);
    await expect(uploadStep(page, 'choose').getByTestId('member-upload-chosen')).toBeEmpty();
  });
});
