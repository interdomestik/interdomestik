import { expect, test } from '@playwright/test';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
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
    for (const entry of ['direct address', 'reloaded address']) {
      await test.step(entry, async () => {
        await gotoApp(page, path, info, { marker: 'verification-ops-page' });
        await expectDrawer(address);
        if (entry === 'reloaded address') {
          await page.reload({ waitUntil: 'domcontentloaded' });
          await expectDrawer(address);
        }
        await close.click();
        await expectList(list);
        await backToHome();
      });
    }
  });
});
