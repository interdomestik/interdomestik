import { openStaffCaseRow } from './gate/staff-case-disclosures';
import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

const goldenId = (...parts: Array<string | number>) => `golden_${parts.join('_').toLowerCase()}`;

test.describe('Staff Claims Readonly', () => {
  test('branch managers can view claims and cannot access other-tenant claim', async ({
    branchManagerPage: page,
  }, testInfo) => {
    await gotoApp(page, routes.staffClaims(testInfo), testInfo, {
      marker: 'staff-page-ready',
    });

    await gotoApp(page, routes.staffClaims(testInfo), testInfo, {
      marker: 'staff-page-ready',
    });

    await page.getByTestId('staff-claims-view').first().click();

    await expect(
      page.getByTestId('staff-claim-detail-ready').filter({ visible: true })
    ).toBeVisible();
    await openStaffCaseRow(page.getByTestId('staff-claim-detail-member'));
    await expect(
      page.getByTestId('staff-claim-detail-member').filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByTestId('staff-claim-detail-agent').filter({ visible: true })
    ).toBeVisible();

    await expect(page.getByRole('button', { name: /assign|update|save|change/i })).toHaveCount(0);

    const other = testInfo.project.name.includes('mk') ? 'ks' : 'mk';
    const otherTenantClaimId = goldenId(`${other}_track_claim_001`);
    await gotoApp(page, routes.staffClaimDetail(otherTenantClaimId, testInfo), testInfo, {
      marker: 'not-found-page',
    });
    await expect(page.getByTestId('not-found-page').filter({ visible: true })).toBeVisible();
  });
});
