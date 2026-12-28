import { E2E_PASSWORD, E2E_USERS } from '@interdomestik/database';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

test.describe('Portal with cases', () => {
  test('keeps a safe projection of the cases', async ({ page }, testInfo) => {
    const isMk = testInfo.project.name.includes('mk');
    const email = (isMk ? E2E_USERS.MK_MEMBER : E2E_USERS.KS_MEMBER_TRACKING).email;
    const origin = new URL(String(testInfo.project.use.baseURL)).origin;
    const login = await page.request.post(`${origin}/api/auth/sign-in/email`, {
      data: { email, password: E2E_PASSWORD },
      headers: { Origin: origin, Referer: `${origin}/login` },
    });
    expect(login.ok(), await login.text()).toBe(true);
    await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'member-dashboard-ready' });

    const portal = page
      .getByTestId('dashboard-page-ready')
      .getByTestId('role-shell')
      .getByTestId('member-dashboard-ready');
    const summary = portal
      .getByTestId('member-home-more')
      .locator('summary')
      .filter({ visible: true });
    await expect(summary).toHaveCount(1);
    await summary.click();
    const list = portal.getByTestId('member-home-case-list');
    const cases = list.getByRole('listitem');
    const expected = isMk ? 2 : 3;
    const titles = isMk
      ? ['Rear ended in Skopje (Baseline)', 'MK Deterministic Claim']
      : [
          'Aksident i lehtë – Demo Tracking',
          'Vonesë në shqyrtim – SLA Demo',
          'E përfunduar – Demo',
        ];
    // The other party, the amounts and the address stay on the case and account pages.
    const raw = isMk
      ? [email, 'Test Insurer', 'MK Auto Osiguruvanje', '500.00', '300.00']
      : [email, 'KS Insurance Co', '250.00', '120.00', '90.00'];

    await expect(cases).toHaveCount(expected);
    // A row names the case with the member's own words (the page the owner chose, #2474).
    for (const title of titles) await expect(list).toContainText(title);
    // prettier-ignore
    const references = isMk ? ['CLM-MK-2026-000001', 'CLM-MK-2026-900001'] : ['CLM-XK-2026-800001'];
    for (const reference of references) await expect(portal).toContainText(reference);
    await expect(list).not.toContainText(/property|other|vehicle|accident|generic/i);
    for (const rawValue of raw) await expect(portal).not.toContainText(rawValue);
    for (let index = 0; index < expected; index += 1)
      await expect(cases.nth(index).getByRole('link')).toHaveCount(1);
    await expect(portal.locator(`a[href="/${routes.getLocale(testInfo)}/help-now"]`)).toBeVisible();
  });
});
