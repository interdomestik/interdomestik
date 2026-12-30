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
    const emptyState = page.getByTestId('member-documents-create-claim').filter({ visible: true });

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
      await emptyState.press('Enter');
      await expect(page.getByTestId('member-cases-page').filter({ visible: true })).toBeVisible();
      return;
    }

    const caseLinks = claimCards.locator('a[href*="/member/claims/"]').filter({ visible: true });
    await expect(caseLinks).toHaveCount(cardCount);

    const requested = page.getByTestId('member-documents-turn-upload').filter({ visible: true });
    const requestHref = (await requested.isVisible()) ? await requested.getAttribute('href') : null;
    const cardHref = requestHref?.replace(/&step=next$/u, '');
    if (requestHref) expect(requestHref).toMatch(/&step=next$/u);
    const requestedCase = requestHref?.split('/upload?')[0];
    const caseLink = requestedCase
      ? caseLinks.and(page.locator(`a[href="${requestedCase}"]`))
      : caseLinks.first();
    const target = await caseLink.getAttribute('href');
    expect(target).toMatch(/\/member\/claims\/[^/?]+$/);
    await caseLink.press('Enter');
    const detail = page.getByTestId('member-claim-detail-page').filter({ visible: true });
    await expect(detail).toBeVisible();
    const evidence = '#member-claim-detail-evidence';
    const cards = detail.getByTestId('claim-information-request');
    const requestLinks = cards.locator('a[href*="/upload?request="]');
    const requestAction = cardHref
      ? requestLinks.and(page.locator(`a[href="${cardHref}"]`))
      : requestLinks.first();
    const hasRequest = (await requestLinks.count()) > 0;
    const action = hasRequest ? requestAction : detail.locator(`${evidence} a[href$="/upload"]`);
    await openMemberCaseSection(
      page,
      hasRequest ? '[data-testid="claim-information-requests"]' : evidence
    );
    const href = await action.getAttribute('href');
    expect(href).toMatch(/\/member\/claims\/[^/]+\/upload(\?request=[0-9a-f-]+)?$/);
    expect(href).toContain(`${target}/upload`);
    if (cardHref) expect(href).toBe(cardHref);
    await action.click();
    await expect(uploadStep(page, 'choose')).toBeVisible();
    expect(page.url()).toContain(href!);
    await expect(uploadStep(page, 'choose').getByTestId('member-upload-chosen')).toBeEmpty();
  });
});
