import { expect } from '@playwright/test';
import mk from '../../src/messages/mk/claims.json';
import sq from '../../src/messages/sq/claims.json';
import { test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

const SECTION_IDS = [
  'member-claim-detail-history',
  'member-claim-detail-progress',
  'member-claim-detail-messaging',
  'member-claim-detail-evidence',
] as const;

test.describe('Member Claim Detail Ops (Golden)', () => {
  test('renders ops claim detail view', async ({ page, loginAs }, testInfo) => {
    await loginAs('member');
    await gotoApp(page, routes.memberClaims(testInfo), testInfo, { marker: 'page-ready' });

    const list = page.getByTestId('member-claims-table-region');
    // The hidden copy of the server stream goes once the page has its own list.
    await expect(list).toHaveCount(1);
    await expect(list).toBeVisible();
    const claimLink = list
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
        const detail = page.getByTestId('member-claim-detail-page');
        const back = detail.getByRole('link', {
          name: continuity.backToWorkspace,
          exact: true,
          includeHidden: true,
        });
        await back.locator('xpath=ancestor::details[1]').locator('summary').click();
        await expect(back).toBeVisible();
        await expect(back).toHaveAttribute('href', routes.member(testInfo));
        const reference = page.getByTestId('member-claim-reference');
        await expect(reference).toBeHidden();
        await detail
          .getByText(catalog.memberCase.case.history, { exact: true })
          .filter({ visible: true })
          .click();
        await expect(reference).toHaveText(/\S/);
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
          continuity.history,
          continuity.progress,
          continuity.messages,
          continuity.evidence,
        ];
        await expect(navigation.getByRole('link')).toHaveCount(SECTION_IDS.length);
        for (const [index, id] of SECTION_IDS.entries()) {
          const link = navigation.getByRole('link').nth(index);
          await expect(link).toHaveAccessibleName(labels[index]);
          await expect(link).toHaveAttribute('href', `#${id}`);
          await link.focus();
          await link.press('Enter');
          await expect(page.locator(`#${id}`)).toBeVisible();
        }

        // Who acts now stands in the head, above the progress of the case.
        await expect(
          page.getByTestId('member-claim-head').getByTestId('member-case-hero')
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
