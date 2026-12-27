import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { getCanonicalRouteForRole } from '../../src/lib/canonical-routes';
import { getProjectUrlInfo, getTenantFromTestInfo, ipForRole } from '../fixtures/auth.project';
import { credsFor } from '../fixtures/auth-users';

const ready = {
  member: 'member-dashboard-ready',
  agent: 'agent-page-ready',
  staff: 'staff-page-ready',
  admin: 'admin-page-ready',
  branch_manager: 'branch-dashboard-title',
} as const;
type Role = keyof typeof ready;
const readyTimeout = 15_000;

const switches: readonly (readonly [Role, Role])[] = [
  ['member', 'agent'],
  ['agent', 'staff'],
  ['staff', 'admin'],
  ['admin', 'branch_manager'],
  ['branch_manager', 'member'],
];

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(({}, info) => {
  test.skip(!['gate-ks-sq', 'gate-mk-mk'].includes(info.project.name), 'KS and MK gate projects');
});

async function signIn(page: Page, role: Role, info: TestInfo, search = '') {
  const { origin, locale } = getProjectUrlInfo(info);
  const { email, password } = credsFor(role, getTenantFromTestInfo(info));
  const response = await page.request.post(`${origin}/api/auth/sign-in/email`, {
    data: { email, password },
    headers: {
      Origin: origin,
      Referer: `${origin}/${locale}/login`,
      'x-forwarded-for': ipForRole(role),
      ...info.project.use.extraHTTPHeaders,
    },
  });
  expect(response.ok(), `Sign in as ${role}`).toBeTruthy();
  const home = getCanonicalRouteForRole(role, locale);
  if (!home) throw new Error(`No home for ${role}`);
  await page.goto(`${origin}${home}${search}`);
  await expect(page.getByTestId(ready[role]).first()).toBeVisible({ timeout: readyTimeout });
}

for (const [oldRole, newRole] of switches) {
  test(`ends the old ${oldRole} tab when the other tab signs in as ${newRole}`, async ({
    context,
    page: oldTab,
  }, info) => {
    const { origin, locale } = getProjectUrlInfo(info);
    await signIn(oldTab, oldRole, info, '?search=Synthetic+Person');
    const otherTab = await context.newPage();
    const landing = oldTab.waitForRequest(
      request => request.isNavigationRequest() && request.url() === `${origin}/${locale}/dashboard`
    );

    await signIn(otherTab, newRole, info);

    await landing;
    await expect(oldTab.getByTestId(ready[newRole]).first()).toBeVisible({ timeout: readyTimeout });
    await expect(oldTab).not.toHaveURL(/Synthetic|search=/);
  });
}

test('ends an older tab after sign-out without a second sign-in', async ({
  context,
  page,
}, info) => {
  const { origin, locale } = getProjectUrlInfo(info);
  await signIn(page, 'member', info);
  const otherTab = await context.newPage();
  await otherTab.goto(`${origin}/${locale}/member`);
  await expect(otherTab.getByTestId(ready.member)).toBeVisible({ timeout: readyTimeout });
  const response = await otherTab.request.post(`${origin}/api/auth/sign-out`, {
    data: {},
    headers: { Origin: origin, ...info.project.use.extraHTTPHeaders },
  });
  expect(response.ok()).toBeTruthy();
  await otherTab.goto(`${origin}/${locale}/login`);
  await expect(page).toHaveURL(`${origin}/${locale}/login`, { timeout: readyTimeout });
  await expect(page.getByTestId(ready.member)).toHaveCount(0);
});

test('reveals a returning member page and focuses and scrolls to its fragment', async ({
  page,
}, info) => {
  const { origin, locale } = getProjectUrlInfo(info);
  await page.setViewportSize({ width: 390, height: 540 });
  await signIn(page, 'member', info);

  await page.goto(`${origin}/${locale}/member/help#member-help-guides`);
  const anchor = page.locator('h2#member-help-guides');

  await expect(anchor).toBeFocused();
  await expect(anchor).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link').filter({
      has: page.getByTestId('member-help-incident-guide-link'),
    })
  ).toBeFocused();
});
