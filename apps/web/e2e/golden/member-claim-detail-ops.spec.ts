import { E2E_CASE_FIXTURES, E2E_PASSWORD, E2E_USERS } from '@interdomestik/database';
import { expect } from '@playwright/test';
import mk from '../../src/messages/mk/claims.json';
import sq from '../../src/messages/sq/claims.json';
import { test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { settledRegion } from '../utils/settled-region';
import { runSequentially } from '../utils/run-sequentially';

const SECTION_IDS = [
  'member-claim-detail-history',
  'member-claim-detail-progress',
  'member-claim-detail-messaging',
  'member-claim-detail-evidence',
] as const;

test.describe('Member Claim Detail Ops (Golden)', () => {
  test('renders ops claim detail view', async ({ page }, testInfo) => {
    const isMk = routes.getLocale(testInfo) === 'mk';
    const member = isMk ? E2E_USERS.MK_MEMBER : E2E_USERS.KS_MEMBER_TRACKING;
    const origin = new URL(String(testInfo.project.use.baseURL)).origin;
    await page.context().clearCookies();
    const login = await page.request.post(`${origin}/api/auth/sign-in/email`, {
      data: { email: member.email, password: E2E_PASSWORD },
      headers: { Origin: origin, Referer: `${origin}/login` },
    });
    expect(login.ok()).toBe(true);
    await gotoApp(page, routes.memberClaims(testInfo), testInfo, { marker: 'page-ready' });

    const cases = await settledRegion(page, 'member-cases-page');
    const list = cases.getByTestId('member-claims-table-region').filter({ visible: true });
    await expect(list).toHaveCount(1);
    const claimId = isMk ? E2E_CASE_FIXTURES.MK_FOREIGN_TENANT.id : 'golden_ks_track_claim_001';
    const title = isMk ? 'Rear ended in Skopje (Baseline)' : 'Aksident i lehtë – Demo Tracking';
    const href = routes.memberClaimDetail(claimId, testInfo);
    const claimLink = list.getByRole('link', { name: title, exact: true });
    await expect(claimLink).toBeVisible();
    await expect(claimLink).toHaveAttribute('href', href);
    await claimLink.click();
    await expect(page).toHaveURL(url => url.pathname === href);
    const catalog = (routes.getLocale(testInfo) === 'mk' ? mk : sq).claims;
    const continuity = catalog.detail.continuity;
    const detail = await settledRegion(page, 'member-claim-detail-page');
    await expect(detail.getByRole('heading', { level: 1 })).toHaveText(title);
    const back = detail.getByRole('link', {
      name: continuity.backToWorkspace,
      exact: true,
      includeHidden: true,
    });
    await back.locator('xpath=ancestor::details[1]').locator('summary').click();
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute('href', routes.member(testInfo));
    const reference = detail.getByTestId('member-claim-reference');
    await expect(reference).toBeHidden();
    await detail
      .getByText(catalog.memberCase.case.history, { exact: true })
      .filter({ visible: true })
      .click();
    await expect(reference).toBeVisible();
    await expect(reference).toHaveText(isMk ? 'CLM-MK-2026-000001' : 'CLM-XK-2026-800001');
    await expect(
      detail.getByTestId('member-case-hero').getByTestId('member-claim-turn')
    ).toBeVisible();

    const navigation = detail.getByRole('navigation', {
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
    await runSequentially([...SECTION_IDS.entries()], async ([index, id]) => {
      const link = navigation.getByRole('link').nth(index);
      await expect(link).toHaveAccessibleName(labels[index]);
      await expect(link).toHaveAttribute('href', `#${id}`);
      await link.focus();
      await link.press('Enter');
      await expect(detail.locator(`#${id}`)).toBeVisible();
    });

    // Who acts now stands in the head, above the progress of the case.
    await expect(
      detail.getByTestId('member-claim-head').getByTestId('member-case-hero')
    ).toHaveCount(1);
    await expect(
      detail.locator('#member-claim-detail-progress').getByTestId('member-claim-progress-summary')
    ).toBeVisible();

    await expect(detail.getByTestId('ops-timeline')).toBeVisible();
    await expect(detail.getByTestId('ops-documents-panel')).toBeVisible();
  });
});
