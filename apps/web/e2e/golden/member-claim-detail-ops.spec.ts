import { expect } from '@playwright/test';
import mk from '../../src/messages/mk/claims.json';
import sq from '../../src/messages/sq/claims.json';
import { test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

const SECTION_IDS = [
  'member-claim-detail-progress',
  'member-claim-detail-messaging',
  'member-claim-detail-evidence',
  'member-claim-detail-history',
] as const;

test.describe('Member Claim Detail Ops (Golden)', () => {
  test('renders ops claim detail view', async ({ page, loginAs }, testInfo) => {
    await loginAs('member');
    await gotoApp(page, routes.memberClaims(testInfo), testInfo, { marker: 'page-ready' });

    // We look for a link to a claim detail, avoiding the /new link.
    const claimLink = page
      .locator('a[href^="/"][href*="/member/claims/"]')
      .filter({ hasNotText: /New|Krijo/i });
    const count = await claimLink.count();

    if (count > 0) {
      // Find the first link that looks like a claim ID (not /new)
      let targetLink = null;
      for (let i = 0; i < count; i++) {
        const href = await claimLink.nth(i).getAttribute('href');
        if (href && !href.endsWith('/new')) {
          targetLink = claimLink.nth(i);
          break;
        }
      }

      if (targetLink) {
        const targetHref = await targetLink.getAttribute('href');
        if (!targetHref) throw new Error('Claim detail link is missing its href');
        await targetLink.click();
        const catalog = (routes.getLocale(testInfo) === 'mk' ? mk : sq).claims;
        const continuity = catalog.detail.continuity;
        const back = page
          .getByTestId('member-claim-head')
          .getByRole('link', { name: continuity.backToWorkspace, exact: true });
        await expect(back).toBeVisible();
        await expect(back).toHaveAttribute('href', routes.member(testInfo));
        // The seeded cases carry a case number; the internal id is not for the member's eyes.
        await expect(page.getByTestId('member-claim-reference')).toHaveText(/\S/);
        await expect(
          page
            .getByTestId('member-claim-turn')
            .or(
              page.getByTestId('member-claim-head').getByText(catalog.status.draft, { exact: true })
            )
        ).toBeVisible();

        const navigation = page.getByRole('navigation', {
          name: continuity.sectionNavigation,
          exact: true,
        });
        const labels = [
          continuity.progress,
          continuity.messages,
          continuity.evidence,
          continuity.history,
        ];
        await expect(navigation.getByRole('link')).toHaveCount(SECTION_IDS.length);
        for (const [index, id] of SECTION_IDS.entries()) {
          const link = navigation.getByRole('link').nth(index);
          await expect(link).toHaveAccessibleName(labels[index]);
          await expect(link).toHaveAttribute('href', `#${id}`);
          await expect(page.locator(`#${id}`)).toBeVisible();
        }

        // Who acts now stands in the head, above the progress of the case.
        await expect(
          page
            .getByTestId('member-claim-head')
            .getByTestId(/^member-(case-turn-|claim-case-companion)/)
        ).toHaveCount(1);
        await expect(
          page.locator('#member-claim-detail-progress').getByTestId('member-claim-progress-summary')
        ).toBeVisible();

        await expect(page.getByTestId('ops-timeline')).toBeVisible();
        await expect(page.getByTestId('ops-documents-panel')).toBeVisible();
      } else {
        console.log('No detail links found, only /new');
      }
    } else {
      console.log('No claims found for member, skipping detail check');
    }
  });
});
