import {
  agentCommissions,
  auditLog,
  db,
  E2E_USERS,
  eq,
  inArray,
  user,
} from '@interdomestik/database';
import type { Page, Route, TestInfo } from '@playwright/test';
import mkAdmin from '../../src/messages/mk/admin-commissions.json';
import mkCommon from '../../src/messages/mk/common.json';
import sqAdmin from '../../src/messages/sq/admin-commissions.json';
import sqCommon from '../../src/messages/sq/common.json';
import { expect, test } from '../fixtures/auth.fixture';
import { gotoApp } from '../utils/navigation';
import { focusedElement, hydrated, note, tenantOf } from '../utils/office-proof';
import { withHeldAnswer } from './held-answer.fixture';
import { waitForTestSignal } from './signal-wait.fixture';

/** Office review 3, section 4, cases 5, 6 and 8 on the commissions page. */
const localeOf = (info: TestInfo) => (tenantOf(info) === 'mk' ? 'mk' : 'sq');
const textsOf = (info: TestInfo) =>
  tenantOf(info) === 'mk'
    ? { page: mkAdmin.admin.commissions_page, common: mkCommon.common }
    : { page: sqAdmin.admin.commissions_page, common: sqCommon.common };

/** The router can keep a hidden copy of a page; read the visible one. */
const shown = (page: Page, testId: string) => page.getByTestId(testId).filter({ visible: true });

async function ownedCommissions(info: TestInfo, count: number, earnedAt: (i: number) => Date) {
  const email = tenantOf(info) === 'mk' ? E2E_USERS.MK_AGENT.email : E2E_USERS.KS_AGENT.email;
  const [agent] = await db.select().from(user).where(eq(user.email, email));
  const prefix = `e2e_office_com_${tenantOf(info)}_${Date.now()}`;
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `${prefix}_${String(i).padStart(2, '0')}`,
    tenantId: agent.tenantId!,
    agentId: agent.id,
    type: 'new_membership' as const,
    status: 'pending' as const,
    amount: '12.50',
    earnedAt: earnedAt(i),
  }));
  await db.insert(agentCommissions).values(rows);
  return rows.map(row => row.id);
}

async function removeCommissions(ids: string[]) {
  await db.delete(auditLog).where(inArray(auditLog.entityId, ids));
  await db.delete(agentCommissions).where(inArray(agentCommissions.id, ids));
}

const statusOf = (id: string) =>
  db
    .select({ status: agentCommissions.status })
    .from(agentCommissions)
    .where(eq(agentCommissions.id, id))
    .then(rows => rows[0]?.status);

type ReloadFailure = 'returned error' | 'lost connection';

async function openCommissions(page: Page, info: TestInfo, markerId: string) {
  await gotoApp(page, `/${localeOf(info)}/admin/commissions`, info, { marker: 'admin-page-ready' });
  await expect(shown(page, `commission-row-${markerId}`)).toBeVisible();
}

/** The list answer carries the owned row, so no server-action id is assumed. */
async function commissionReloadAnswer(route: Route, markerId: string, failure?: ReloadFailure) {
  const response = await route.fetch();
  const body = await response.text();
  if (!body.includes(markerId)) return { response, body };
  expect(response.status()).toBe(200);
  if (failure === 'lost connection') return { response, intercept: 'drop' as const };

  const returnedBody =
    failure === 'returned error'
      ? body
          .split('\n')
          .map(line =>
            line.includes(markerId)
              ? line.replace(
                  /^([0-9a-f]+):.*$/,
                  '$1:{"success":false,"error":"Failed to fetch commissions"}'
                )
              : line
          )
          .join('\n')
      : body;
  return { response, body: returnedBody, intercept: 'return' as const };
}

function prepareCommissionReload(markerId: string, failure?: ReloadFailure) {
  return (route: Route) => {
    const request = route.request();
    if (request.method() === 'POST' && request.headers()['next-action']) {
      return commissionReloadAnswer(route, markerId, failure);
    }
    return undefined;
  };
}

async function voidRow(page: Page, info: TestInfo, id: string) {
  await shown(page, `commission-row-${id}`).getByRole('combobox').click();
  await page.getByRole('option', { name: textsOf(info).page.statuses.void, exact: true }).click();
}

for (const failure of ['returned error', 'lost connection'] as const) {
  test(`case 5: the list reload fails once as a ${failure}`, async ({ adminPage: page }, info) => {
    test.setTimeout(180_000);
    const ids = await ownedCommissions(info, 3, i => new Date(Date.now() - i * 1000));
    try {
      const texts = textsOf(info);
      await openCommissions(page, info, ids[0]);
      const bulk = shown(page, 'bulk-approve-commissions');
      for (const id of ids.slice(0, 2)) {
        const box = shown(page, `commission-select-${id}`);
        await hydrated(box);
        await box.click();
      }
      await expect(bulk).toBeEnabled();

      const alerts = page
        .getByRole('alert')
        .filter({ hasText: texts.common.officeList.readFailed });
      await withHeldAnswer(
        page,
        '**/admin/commissions**',
        prepareCommissionReload(ids[0], failure),
        async ({ finished, release }) => {
          await voidRow(page, info, ids[2]);

          // Case 8: the loading state, while the read is held.
          const loading = page
            .locator('[aria-live]')
            .filter({ hasText: texts.common.loading, visible: true });
          await expect(loading.first()).toBeVisible();
          const loadingAnnouncements = await loading.count();
          note(
            `case8 ${tenantOf(info)} loading live regions during reload=${loadingAnnouncements}`
          );
          expect.soft(loadingAnnouncements, 'loading is announced once').toBe(1);
          await expect(bulk).toBeDisabled();
          release();
          await waitForTestSignal(info, `Finish the reload as a ${failure}`, finished);
          await expect(alerts).toHaveCount(1);
        }
      );

      await expect(bulk).toBeDisabled();
      await expect.poll(() => statusOf(ids[2])).toBe('void');
      if (failure === 'returned error') {
        await expect(alerts).toContainText(texts.common.officeList.staleAfterReadFailure);
        for (const id of ids) {
          await expect(shown(page, `commission-row-${id}`)).toBeVisible();
          await expect(shown(page, `commission-select-${id}`)).toBeDisabled();
          await expect(shown(page, `commission-row-${id}`).getByRole('combobox')).toBeDisabled();
        }
      } else {
        for (const id of ids) {
          await expect(shown(page, `commission-row-${id}`)).toHaveCount(0);
        }
      }
      note(`case5 ${tenantOf(info)} ${failure} alert="${await alerts.innerText()}"`);

      const retry = alerts
        .locator('..')
        .getByRole('button', { name: texts.common.officeList.retry });
      await retry.focus();
      await page.keyboard.press('Enter');
      await expect(shown(page, `commission-row-${ids[0]}`)).toBeVisible();
      await expect(alerts).toHaveCount(0);
      const focus = await focusedElement(page);
      note(`case5 ${tenantOf(info)} ${failure} focus after keyboard retry=${focus}`);
      expect(focus).toContain(texts.page.commissions.title);
      await expect(shown(page, `commission-select-${ids[2]}`)).toBeDisabled();
      if (failure === 'returned error') await expect(bulk).toBeEnabled();
    } finally {
      await removeCommissions(ids);
    }
  });
}

test('case 6: on a phone a change far down does not move the page', async ({
  adminPage: page,
}, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  // The page lists the newest hundred, so the owned rows are the newest ones.
  const newest = Date.now() + 60 * 60_000;
  const ids = await ownedCommissions(info, 25, i => new Date(newest - i * 60_000));
  try {
    await openCommissions(page, info, ids[0]);
    const target = ids[22];
    const row = shown(page, `commission-row-${target}`);
    await hydrated(shown(page, `commission-select-${target}`));
    await row.scrollIntoViewIfNeeded();
    await row.evaluate(node => node.scrollIntoView({ block: 'center' }));
    const settings = page
      .getByText(textsOf(info).page.settings.title, { exact: true })
      .filter({ visible: true })
      .locator('xpath=ancestor::div[2]');
    const top = () => row.evaluate(node => Math.round(node.getBoundingClientRect().top));
    const height = () => settings.evaluate(node => Math.round(node.getBoundingClientRect().height));
    await row.getByRole('combobox').scrollIntoViewIfNeeded();
    const before = { top: await top(), settings: await height() };
    const amountHeight = await row
      .getByText(/12[.,]50/)
      .evaluate(node => Math.round(node.getBoundingClientRect().height));
    expect(amountHeight, 'the amount stays on one line').toBeLessThanOrEqual(32);

    const during = await withHeldAnswer(
      page,
      '**/admin/commissions**',
      prepareCommissionReload(ids[0]),
      async ({ finished, release }) => {
        await voidRow(page, info, target);
        await expect(
          page
            .locator('[aria-live]')
            .filter({ hasText: textsOf(info).common.loading })
            .first()
        ).toBeAttached();
        const position = { top: await top(), settings: await height() };
        release();
        await waitForTestSignal(info, 'Return the reloaded commissions', finished);
        await expect.poll(() => statusOf(target)).toBe('void');
        await expect(row.getByRole('combobox')).toBeEnabled();
        return position;
      }
    );
    const after = { top: await top(), settings: await height() };
    note(
      `case6 ${tenantOf(info)} before=${JSON.stringify(before)} during=${JSON.stringify(during)} after=${JSON.stringify(after)}`
    );
    expect(during.settings).toBe(before.settings);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(2);
    expect
      .soft(Math.abs(during.top - before.top), 'row moves while reloading')
      .toBeLessThanOrEqual(2);
  } finally {
    await removeCommissions(ids);
  }
});
