import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { ACCOUNT_TAB_MARKER } from '../../src/lib/account-tab-browser';
import { getCanonicalRouteForRole } from '../../src/lib/canonical-routes';
import { getProjectUrlInfo, getTenantFromTestInfo, ipForRole } from '../fixtures/auth.project';
import { credsFor } from '../fixtures/auth-users';
import { gotoApp } from '../utils/navigation';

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
  info.skip(!['gate-ks-sq', 'gate-mk-mk'].includes(info.project.name), 'KS and MK gate projects');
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
  await expect(otherTab.getByTestId('role-shell').getByTestId(ready.member)).toBeVisible({
    timeout: readyTimeout,
  });
  const response = await otherTab.request.post(`${origin}/api/auth/sign-out`, {
    data: {},
    headers: { Origin: origin, ...info.project.use.extraHTTPHeaders },
  });
  expect(response.ok()).toBeTruthy();
  await otherTab.goto(`${origin}/${locale}/login`);
  await expect(page).toHaveURL(`${origin}/${locale}/login`, { timeout: readyTimeout });
  await expect(page.getByTestId(ready.member)).toHaveCount(0);
});

async function signOutFromMenu(page: Page) {
  await page.getByTestId('sidebar-user-menu-button').filter({ visible: true }).click();
  await page.getByRole('menu').getByRole('menuitem').last().click();
}

function watchMemberCaseFrames(selector: string) {
  const report = (window as Window & { recordMemberCaseFlash?: (title: string) => Promise<void> })
    .recordMemberCaseFlash;
  function inspectFrame() {
    const visibleCase = Array.from(document.querySelectorAll(selector)).find(title =>
      title.checkVisibility({ visibilityProperty: true })
    );
    if (visibleCase && report) void report(visibleCase.textContent ?? '');
    else requestAnimationFrame(inspectFrame);
  }
  requestAnimationFrame(inspectFrame);
}

test('Back from the website after a role switch never shows a member case title', async ({
  context,
  page,
}, info) => {
  const { origin, locale } = getProjectUrlInfo(info);
  await signIn(page, 'member', info);
  const memberHome = page.url();
  await page.getByTestId('role-shell').getByTestId('member-home-more').locator('summary').click();
  const caseTitles =
    '[data-testid="member-home-view"] a[href*="/member/claims/"] [data-slot="row-title"]';
  await expect(page.locator(caseTitles).filter({ visible: true }).first()).toBeVisible();
  await page.getByTestId('sidebar-user-menu-button').filter({ visible: true }).click();
  const websiteLabel = locale === 'mk' ? 'Назад кон веб-страницата' : 'Kthehu tek Uebfaqja';
  await page.getByRole('menuitem', { name: websiteLabel }).click();
  await expect(page).toHaveURL(`${origin}/${locale}`);
  await expect(page.getByRole('main')).toBeVisible();

  const otherTab = await context.newPage();
  await signIn(otherTab, 'agent', info);
  await page.bringToFront();

  const flashes: string[] = [];
  await page.exposeFunction('recordMemberCaseFlash', (title: string) => flashes.push(title));
  await page.addInitScript(watchMemberCaseFrames, caseTitles);
  await page.evaluate(watchMemberCaseFrames, caseTitles);

  const endpoint = `${origin}/account-tab`;
  let release = () => {};
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route(endpoint, async route => {
    await held;
    await route.continue();
  });
  try {
    const checking = page.waitForRequest(endpoint, { timeout: readyTimeout });
    await Promise.all([page.goBack({ waitUntil: 'commit' }), checking]);
    await expect(page).toHaveURL(memberHome);
    // Keep the account check pending across a paint on the restored route.
    await page.evaluate(
      () =>
        new Promise<void>(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        })
    );
    expect(flashes).toEqual([]);
    await expect(page.locator(caseTitles).filter({ visible: true })).toHaveCount(0);
  } finally {
    release();
  }

  await expect(page.getByTestId(ready.agent).first()).toBeVisible({ timeout: readyTimeout });
  expect(flashes).toEqual([]);
});

test('confirms a seeded branch manager on admin account and ends the tab on a switch', async ({
  context,
  page,
}, info) => {
  const { origin, locale } = getProjectUrlInfo(info);
  await signIn(page, 'branch_manager', info);
  await gotoApp(page, `/${locale}/admin/account`, info, { marker: 'role-shell' });
  const check = await page.request.get(`${origin}/account-tab`, { maxRedirects: 0 });
  expect(check.status()).toBe(200);
  expect(check.headers()['cache-control']).toContain('no-store');
  expect(check.headers()['set-cookie'] ?? '').not.toMatch(/session_(?:token|data)/);
  expect(await check.text()).toMatch(/data-viewer="[a-f0-9]{24}"/);

  const otherTab = await context.newPage();
  await signIn(otherTab, 'member', info);
  await expect(page).toHaveURL(`${origin}/${locale}/member`, { timeout: readyTimeout });
  await expect(page.getByTestId('role-shell').getByTestId(ready.member)).toBeVisible({
    timeout: readyTimeout,
  });
});

test('discards the late account page answer after sign-out only', async ({
  context,
  page,
}, info) => {
  const { origin, locale } = getProjectUrlInfo(info);
  await signIn(page, 'member', info);
  const oldTab = await context.newPage();
  const endpoint = `${origin}/account-tab`;
  let release = () => {};
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  let captured = false;

  // Make the answer observe the new marker before the storage event is delivered.
  await oldTab.addInitScript(() => {
    window.addEventListener('storage', event => event.stopImmediatePropagation());
  });
  await oldTab.route(
    endpoint,
    async route => {
      const response = await route.fetch({ maxRedirects: 0 });
      captured = response.ok() && /data-viewer="[a-f0-9]{24}"/.test(await response.text());
      await held;
      await route.fulfill({ response });
    },
    { times: 1 }
  );

  try {
    await page.evaluate(key => localStorage.removeItem(key), ACCOUNT_TAB_MARKER);
    await oldTab.goto(`${origin}/${locale}/member`, { waitUntil: 'commit' });
    await expect.poll(() => captured, { timeout: readyTimeout }).toBe(true);
    await expect(oldTab.getByTestId('role-shell').getByTestId(ready.member)).toBeHidden();
    await signOutFromMenu(page);
    await expect(page).toHaveURL(`${origin}/${locale}/login`, { timeout: readyTimeout });
    await expect
      .poll(() => oldTab.evaluate(key => localStorage.getItem(key), ACCOUNT_TAB_MARKER))
      .toMatch(/^out:/);
  } finally {
    release();
  }

  await expect(oldTab).toHaveURL(`${origin}/${locale}/login`, { timeout: readyTimeout });
  await expect(oldTab.getByTestId(ready.member)).toHaveCount(0);
});

test('two confirmed country-host tabs leave when one signs out during cutover', async ({
  context,
  page,
}, info) => {
  const { origin, locale } = getProjectUrlInfo(info);
  const neutral = new URL('/account-tab', origin);
  neutral.hostname = neutral.hostname.replace(/^(ks|mk)\./, 'ida.');
  info.skip(neutral.origin === origin, 'requires a country-host project');

  await signIn(page, 'member', info);
  const oldTab = await context.newPage();
  await gotoApp(oldTab, `/${locale}/member`, info, { marker: ready.member });
  await expect(page.getByTestId('role-shell').getByTestId(ready.member)).toBeVisible();

  const login = `${origin}/${locale}/login`;
  // Model the cutover at the fetch boundary. The blank landing cannot write a login-mount marker.
  await context.route(login, route =>
    route.fulfill({ contentType: 'text/html', body: '<body></body>' })
  );
  await oldTab.route(`${origin}/account-tab`, route =>
    route.fulfill({ status: 301, headers: { location: neutral.href } })
  );
  await signOutFromMenu(page);
  await expect(page).toHaveURL(login, { timeout: readyTimeout });
  await expect(oldTab).toHaveURL(login, { timeout: readyTimeout });
  await expect(oldTab.getByTestId(ready.member)).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), ACCOUNT_TAB_MARKER)).toMatch(
    /^out:/
  );
});

test('reveals a returning member page and focuses and scrolls to its fragment', async ({
  page,
}, info) => {
  const { origin, locale } = getProjectUrlInfo(info);
  await page.setViewportSize({ width: 390, height: 540 });
  await signIn(page, 'member', info);

  await page.goto(`${origin}/${locale}/member/help#member-help-guides`);
  const anchor = page
    .getByTestId('role-shell')
    .locator('h2#member-help-guides')
    .filter({ visible: true });

  await expect(anchor).toBeFocused();
  await expect(anchor).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(
    page
      .getByTestId('role-shell')
      .getByRole('link')
      .filter({
        has: page.getByTestId('member-help-incident-guide-link'),
      })
  ).toBeFocused();
});
