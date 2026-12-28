import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Dashboard Access Verification', () => {
  test('Member.ks.a1 should land on /member and see member dashboard', async ({
    authenticatedPage: page,
  }, testInfo) => {
    // authenticatedPage fixture defaults to member login (member.ks.a1)
    await gotoApp(page, routes.member(), testInfo);

    // URL verification
    expect(page.url()).toContain('/member');

    // Dashboard markers
    await expect(
      page.getByTestId('member-dashboard-ready').filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByTestId('member-dashboard-ready').locator('section[aria-label]')
    ).toHaveCount(2);
  });

  test('Agent.ks.a1 should land on /agent and see agent dashboard', async ({
    agentPage: page,
  }, testInfo) => {
    // agentPage fixture uses agent.ks.a1
    await gotoApp(page, `/${routes.getLocale(testInfo)}/agent`, testInfo, {
      marker: 'agent-page-ready',
    });
    await expect(page).toHaveURL(/\/agent$/);

    // Dashboard markers
    await expect(page.getByTestId('dashboard-page-ready').filter({ visible: true })).toBeVisible();

    await page
      .getByTestId('agent-home-more')
      .filter({ visible: true })
      .locator('> summary')
      .click();
    // Check for agent-specific elements using more specific locators
    await expect(page.getByTestId('agent-pulse-active').filter({ visible: true })).toBeVisible();
    const menuNav = page
      .getByTestId('agent-top-navigation')
      .or(page.getByTestId('role-shell-bottom-nav'));
    await menuNav.filter({ visible: true }).getByRole('button').click();
    await expect(
      page.locator('a[href$="/agent/commissions"]').filter({ visible: true })
    ).toBeVisible();
  });

  test('Member should not be able to access /agent area', async ({
    authenticatedPage: page,
  }, testInfo) => {
    // Attempt to navigate to agent portal as a regular member
    // The answer streams, so its status (200) can be sent before the refusal: the page is the proof.
    // A server error is no refusal, whatever page it shows.
    const response = await gotoApp(page, routes.agent(), testInfo, { marker: 'not-found-page' });
    expect([200, 404]).toContain(response?.status());
    await expect(page.getByTestId('agent-page-ready')).toHaveCount(0);
    await expect(page.getByTestId('agent-members-list')).toHaveCount(0);
  });

  test('Agent entering the member dashboard opens the agent workspace', async ({
    agentPage: page,
  }, testInfo) => {
    const origin = new URL(testInfo.project.use.baseURL as string).origin;
    await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'agent-pro-shell' });

    await expect(page).toHaveURL(`${origin}${routes.agentWorkspace(testInfo)}`);
    await expect(page.getByTestId('member-dashboard-ready')).toHaveCount(0);
  });
});
