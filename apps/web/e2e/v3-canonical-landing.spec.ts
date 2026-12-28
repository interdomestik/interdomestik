import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

const canonicalCases = [
  {
    role: 'member' as const,
    target: (info: Parameters<typeof routes.member>[0]) => routes.member(info),
    marker: 'member-dashboard-ready',
  },
  {
    role: 'agent' as const,
    target: (info: Parameters<typeof routes.getLocale>[0]) => `/${routes.getLocale(info)}/agent`,
    marker: 'agent-page-ready',
  },
  {
    role: 'staff' as const,
    target: (info: Parameters<typeof routes.staffClaims>[0]) => routes.staffClaims(info),
    marker: 'staff-page-ready',
  },
  {
    role: 'admin' as const,
    target: (info: Parameters<typeof routes.admin>[0]) => routes.admin(info),
    marker: 'admin-page-ready',
  },
];

test.describe('V3 Canonical Landing', () => {
  for (const scenario of canonicalCases) {
    test(`${scenario.role} lands on canonical route`, async ({ page, loginAs }, testInfo) => {
      await loginAs(scenario.role);

      const target = scenario.target(testInfo);
      await gotoApp(page, routes.login(testInfo), testInfo, { marker: scenario.marker });

      await expect(page).toHaveURL(new RegExp(`${target}$`));
      await expect(page.getByTestId(scenario.marker).filter({ visible: true })).toBeVisible();

      if (scenario.role === 'agent') {
        await page
          .getByTestId('agent-home-more')
          .filter({ visible: true })
          .locator('> summary')
          .click();
        await expect(
          page.getByTestId('agent-pulse-active').filter({ visible: true })
        ).toBeVisible();
        await expect(page.getByTestId('legacy-banner')).toHaveCount(0);
      }
    });
  }
  test('the agent root stays the agent home and leads to the members', async ({
    page,
    loginAs,
  }, testInfo) => {
    await loginAs('agent');
    const root = `/${routes.getLocale(testInfo)}/agent`;
    await gotoApp(page, root, testInfo, { marker: 'agent-page-ready' });
    await expect(page).toHaveURL(new RegExp(`${root}$`));

    const members = routes.agentMembers(testInfo);
    await page.locator(`a[href="${members}"]:visible`).first().click();
    await expect(page).toHaveURL(new RegExp(`${members}$`));
    await expect(page.getByTestId('agent-members-ready').filter({ visible: true })).toBeVisible();
  });
});
