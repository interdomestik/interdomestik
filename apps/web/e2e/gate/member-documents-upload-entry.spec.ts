import { openMemberCaseSection } from './member-case-section.fixture';
import { expect, test } from '../fixtures/auth.fixture';
import { uploadStep } from '../utils/member-upload';
import { gotoApp } from '../utils/navigation';

test.describe('Member Documents Upload Entry', () => {
  test('member documents leads to the owning case and its admitted upload', async ({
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

    const caseLinks = claimCards.locator('a[href*="/member/claims/"]');
    await expect(caseLinks).toHaveCount(cardCount);

    const requested = page.getByTestId('member-documents-turn-upload').filter({ visible: true });
    const entry = requested.or(caseLinks.first()).first();
    const target = await entry.getAttribute('href');
    expect(target).toMatch(/\/member\/claims\/[^/?]+(?:\/upload\?request=[^&]+)?$/);
    await entry.click();
    let href = target;
    if (!target?.includes('/upload?')) {
      await expect(
        page.getByTestId('member-claim-detail-page').filter({ visible: true })
      ).toBeVisible();
      const heroUpload = page.getByTestId('member-claim-upload').filter({ visible: true });
      if (!(await heroUpload.isVisible())) {
        await openMemberCaseSection(page, '#member-claim-detail-evidence');
      }
      const action = heroUpload
        .or(page.locator('#member-claim-detail-evidence:visible a[href*="/upload"]'))
        .first();
      href = await action.getAttribute('href');
      expect(href).toMatch(/\/member\/claims\/[^/]+\/upload(\?request=[0-9a-f-]+)?$/);
      expect(href).toContain(`${target}/upload`);
      await action.click();
    }
    await expect(uploadStep(page, 'choose')).toBeVisible();
    expect(page.url()).toContain(href!);
    await expect(uploadStep(page, 'choose').getByTestId('member-upload-chosen')).toBeEmpty();
  });
});
