import { E2E_USERS } from '@interdomestik/database';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { withAuditPaymentRows } from './admin-audit-payment.fixture';
import { isKsGateProject, isMkGateProject } from './gate-project-identity';
import { requireSeededHost, signInAs } from './nine-role-actor';

// The branch managers and their pending cash payments come from seed-golden/users.ts and leads.ts.
const KS_PAYMENT = {
  actor: 'KS_BRANCH_MANAGER',
  branchId: 'ks_branch_a',
  id: 'golden_attempt_ks_a_cash_lead_1',
  email: 'ks_a_cash_lead_1@example.com',
} as const;

const MK_PAYMENT = {
  actor: 'MK_BRANCH_MANAGER',
  branchId: 'mk_branch_a',
  id: 'golden_pay_attempt_balkan',
  email: 'lead.balkan@example.com',
} as const;

test.use({ viewport: { width: 1440, height: 900 } });

test('branch manager closes a payment without adding a stop to Back', async ({ page }, info) => {
  requireSeededHost(info, name => isKsGateProject(name) || isMkGateProject(name), 55_000);
  const payment = isMkGateProject(info.project.name) ? MK_PAYMENT : KS_PAYMENT;
  const { origin } = getProjectUrlInfo(info, null);
  const homePath = routes.adminBranchDetail(payment.branchId, info);
  const home = new URL(homePath, origin);
  const list = new URL(routes.adminLeads(info), origin);
  list.searchParams.set('fromBranch', '1');
  const filteredList = new URL(list);
  filteredList.searchParams.set('query', payment.email);

  const branchTitle = page.getByTestId('branch-dashboard-title').filter({ visible: true });
  const paymentsLink = page.locator(`a[href="${list.pathname}${list.search}"]:visible`).first();
  const rows = page.getByTestId('cash-verification-row').filter({ visible: true });
  const row = rows.filter({ has: page.getByText(payment.email, { exact: true }) });
  const drawer = page.getByTestId('ops-drawer');
  const close = drawer.locator('button[data-slot="sheet-close"]');
  const search = page.getByTestId('verification-search-input');

  function detailAddress(listAddress: URL) {
    const address = new URL(listAddress);
    address.searchParams.set('selected', payment.id);
    return address;
  }

  async function expectList(address: URL) {
    await expect(page).toHaveURL(address.href);
    await expect(drawer).toBeHidden();
    await expect(row).toBeVisible();
  }

  async function expectDrawer(address: URL) {
    await expect(page).toHaveURL(address.href);
    await expect(drawer.getByText(payment.email, { exact: true })).toBeVisible();
  }

  async function enterPayments() {
    await paymentsLink.click();
    await expectList(list);
  }

  async function openPayment(address: URL) {
    await row.getByTestId('verification-details-button').click();
    await expectDrawer(detailAddress(address));
  }

  async function backToHome() {
    await page.goBack({ waitUntil: 'commit' });
    await expect(page).toHaveURL(home.href);
    await expect(branchTitle).toBeVisible();
  }

  await signInAs(page, info, payment.actor, '10.0.78.31');
  await gotoApp(page, homePath, info, { marker: 'branch-dashboard-title' });
  await expect(page).toHaveURL(home.href);

  await test.step('button and Escape close two successive opens before one Back to home', async () => {
    await enterPayments();
    await openPayment(list);
    await close.click();
    await expectList(list);
    await openPayment(list);
    await page.keyboard.press('Escape');
    await expectList(list);
    await backToHome();
  });

  await test.step('two rapid close presses consume one payment entry', async () => {
    await enterPayments();
    await openPayment(list);
    await expect(close).toBeVisible();
    // Deliver both clicks before the browser can publish the first history traversal.
    await close.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expectList(list);
    await backToHome();
  });

  await test.step('the chosen search survives closing and browser Back', async () => {
    await enterPayments();
    await search.fill(payment.email);
    await expectList(filteredList);
    await expect(rows).toHaveCount(1);
    await openPayment(filteredList);
    await close.click();
    await expectList(filteredList);
    await expect(search).toHaveValue(payment.email);
    await expect(rows).toHaveCount(1);

    await openPayment(filteredList);
    await page.goBack({ waitUntil: 'commit' });
    await expectList(filteredList);
    await expect(search).toHaveValue(payment.email);
    await expect(rows).toHaveCount(1);
    await backToHome();
  });

  await test.step('an address-opened payment closes in place with and without a reload', async () => {
    const address = detailAddress(list);
    const path = `${address.pathname}${address.search}`;
    async function closeAddressOpenedPayment(reload: boolean) {
      await gotoApp(page, path, info, { marker: 'verification-ops-page' });
      await expectDrawer(address);
      if (reload) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expectDrawer(address);
      }
      await close.click();
      await expectList(list);
      await backToHome();
    }
    await test.step('direct address', () => closeAddressOpenedPayment(false));
    await test.step('reloaded address', () => closeAddressOpenedPayment(true));
  });
});

for (const width of [390, 1440]) {
  test(`admin retains the audit page and payment return across languages at ${width}px`, async ({
    page,
  }, info) => {
    requireSeededHost(info, name => isKsGateProject(name) || isMkGateProject(name), 55_000);
    const mk = isMkGateProject(info.project.name);
    const payment = mk ? MK_PAYMENT : KS_PAYMENT;
    const actor = mk ? 'MK_ADMIN' : 'KS_ADMIN';
    const start = mk ? 'mk' : 'sq';
    const target = mk ? 'sq' : 'mk';

    await page.setViewportSize({ width, height: 900 });
    await signInAs(page, info, actor, '10.0.78.32');
    await withAuditPaymentRows(E2E_USERS[actor].tenantId, payment.id, width, async fixture => {
      await gotoApp(page, `/${start}/admin/audit-log`, info, { marker: 'audit-log-page' });
      const form = page.getByTestId('audit-log-filters').filter({ visible: true });
      await form.locator('select[name="action"]').selectOption(fixture.action);
      await form.locator('input[name="from"]').fill(fixture.day);
      await form.locator('input[name="to"]').fill(fixture.day);
      await form.getByTestId('audit-log-apply').click();
      await expect(page).toHaveURL(url => url.searchParams.get('to') === fixture.day);
      await page.getByTestId('audit-log-next').filter({ visible: true }).click();

      const proof = page.getByTestId('audit-log-payment-proof').filter({ visible: true });
      const rows = page.getByTestId('audit-log-row').filter({ visible: true });
      await expect(proof).toHaveCount(1);
      await expectAuditRows(rows, [payment.id, fixture.otherEntity]);
      const auditPage = new URL(page.url());
      expect(auditPage.searchParams.get('beforeId')).toBe(fixture.cursorId);
      expect(auditPage.searchParams.get('beforeCreatedAt')).toBeTruthy();

      await switchAuditLanguage(page, width, target);
      await expectAuditAddress(page, target, auditPage.search);
      await expectAuditRows(rows, [payment.id, fixture.otherEntity]);
      await proof.click();
      const drawer = page.getByTestId('ops-drawer');
      await expect(drawer.getByText(payment.email, { exact: true })).toBeVisible();
      await page.goBack({ waitUntil: 'commit' });
      await expectAuditAddress(page, target, auditPage.search);
      await expectAuditRows(rows, [payment.id, fixture.otherEntity]);

      await proof.click();
      await expect(drawer.getByText(payment.email, { exact: true })).toBeVisible();
      await drawer.locator('button[data-slot="sheet-close"]').click();
      await expect(drawer).toBeHidden();
      await switchAuditLanguage(page, width, start);
      await expect(page).toHaveURL(url => url.pathname === routes.adminLeads(start));
      await page.getByTestId('verification-audit-return').filter({ visible: true }).click();
      await expectAuditAddress(page, start, auditPage.search);
      await expectAuditRows(rows, [payment.id, fixture.otherEntity]);
    });
  });
}

function expectAuditAddress(page: Page, locale: string, search: string) {
  return expect(page).toHaveURL(
    url => url.pathname === `/${locale}/admin/audit-log` && url.search === search
  );
}

async function expectAuditRows(rows: Locator, entities: readonly [string, string]) {
  await expect(rows).toHaveCount(entities.length);
  await expect(rows.first().getByText(entities[0], { exact: true })).toBeVisible();
  await expect(rows.last().getByText(entities[1], { exact: true })).toBeVisible();
}

async function switchAuditLanguage(page: Page, width: number, locale: 'sq' | 'mk') {
  if (width === 390) {
    await page.getByTestId('role-shell-bottom-nav').getByRole('button').last().click();
    const name = locale === 'sq' ? 'SQ · Shqip' : 'МК · Македонски';
    const sheet = page.getByRole('dialog');
    const choice = sheet.getByRole('button', { name, exact: true });
    await choice.click();
    await expect(page).toHaveURL(url => url.pathname.startsWith('/' + locale + '/'));
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    return;
  }
  await page.getByTestId('sidebar-user-menu-button').filter({ visible: true }).click();
  await page.getByRole('menuitem', { name: /Gjuha|Јазик/ }).press('ArrowRight');
  const name = locale === 'sq' ? /Shqip/ : /Македонски/;
  await page.getByRole('menuitem', { name }).click();
}
