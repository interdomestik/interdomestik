import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

test.describe('Member and agent portal separation', () => {
  test('agent visits to the member home and claims open the agent workspace', async ({
    agentPage: page,
  }, testInfo) => {
    const workspace = routes.agentWorkspace(testInfo);
    const origin = new URL(testInfo.project.use.baseURL as string).origin;

    for (const route of [routes.member(testInfo), routes.memberClaims(testInfo)]) {
      await gotoApp(page, route, testInfo, { marker: 'agent-pro-shell' });
      await expect(page).toHaveURL(`${origin}${workspace}`);
      await expect(page.getByTestId('agent-switch-lite')).toBeVisible();
      await expect(page.getByTestId('member-dashboard-ready')).toHaveCount(0);
      await expect(page.getByTestId('member-claims-body')).toHaveCount(0);
    }
  });

  test('a member still sees the member portal and navigation', async ({
    authenticatedPage: page,
  }, testInfo) => {
    await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'member-dashboard-ready' });

    const portal = page.getByTestId('role-shell').getByTestId('member-dashboard-ready');
    await expect(portal.locator('section[aria-label]')).toHaveCount(2);
    await expect(
      portal.locator(`a[href="${routes.memberMembership(testInfo)}"]:visible`)
    ).toBeVisible();
    const summary = portal
      .getByTestId('member-home-more')
      .locator('summary')
      .filter({ visible: true });
    await expect(summary).toHaveCount(1);
    await summary.click();
    await expect(portal.getByTestId('member-start').getByRole('link')).toHaveAttribute(
      'href',
      routes.memberNewClaim(testInfo)
    );
    await expect(
      page.getByTestId('member-membership-access').first().locator('[data-lifecycle-status]')
    ).toHaveAttribute('data-lifecycle-status', 'active');
    await expect(
      page.getByTestId('member-membership-access').first().locator('[data-access]')
    ).toHaveAttribute('data-access', 'allowed');
    await expect(page.getByTestId('agent-pro-shell')).toHaveCount(0);
    await expect(portal.locator(`a[href="/${routes.getLocale(testInfo)}/help-now"]`)).toBeVisible();
    const navigation = page.getByTestId('role-shell').locator('nav');
    await expect(
      navigation.locator(`a[href="${routes.member(testInfo)}/claims"]:visible`).first()
    ).toBeVisible();
  });
});
