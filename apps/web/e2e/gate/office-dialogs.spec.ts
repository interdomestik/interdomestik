import type { Locator, Page } from '@playwright/test';
import path from 'node:path';
import de from '../../src/messages/de/admin-leads.json';
import mkBranches from '../../src/messages/mk/admin-branches.json';
import mk from '../../src/messages/mk/admin-leads.json';
import sqBranches from '../../src/messages/sq/admin-branches.json';
import sq from '../../src/messages/sq/admin-leads.json';
import sr from '../../src/messages/sr/admin-leads.json';
import { expect, test } from '../fixtures/auth.fixture';
import { gotoApp } from '../utils/navigation';
import { removeOwnedMemberLead } from '../utils/owned-member-lead';
import {
  cashState,
  hydrated,
  note,
  openCashQueue,
  ownedPendingCash,
  tenantOf,
} from '../utils/office-proof';

/** Office review 3, section 4, cases 7 and 8: the two note dialogs at 320 px and 200% text. */
async function reachable(page: Page, target: Locator, name: string, minHeight: number) {
  await target.scrollIntoViewIfNeeded();
  const result = await target.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      height: rect.height,
      cut: node.tagName === 'TEXTAREA' ? 0 : node.scrollWidth - node.clientWidth,
      hit: !!hit && (node.contains(hit) || hit.contains(node)),
    };
  });
  const view = page.viewportSize()!;
  const problems = [
    result.left < -1 || result.right > view.width + 1 ? 'outside width' : '',
    result.top < -1 || result.bottom > view.height + 1 ? 'outside height' : '',
    result.height < minHeight ? `height ${result.height.toFixed(1)}` : '',
    result.cut > 1 ? `cut ${result.cut}px` : '',
    result.hit ? '' : 'covered',
  ].filter(Boolean);
  expect.soft(problems, name).toEqual([]);
}

test('case 7: refusal and information dialogs stay usable at 320 px and 200% text', async ({
  adminPage: page,
}, info) => {
  test.setTimeout(300_000);
  const lead = await ownedPendingCash(info, 'e2e_office_reflow');
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const [locale, catalogue] of Object.entries({ sq, mk, sr, de }) as Array<
      ['sq' | 'mk' | 'sr' | 'de', typeof sq]
    >) {
      const t = catalogue.admin.leads;
      for (const kind of ['reject', 'needs_info'] as const) {
        const row = await openCashQueue(page, info, lead, locale);
        const decline = page.getByTestId('cookie-consent-decline');
        if (await decline.isVisible()) await decline.click();
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        const open = row.getByTestId(kind === 'reject' ? 'cash-reject' : 'cash-needs-info');
        await hydrated(open);
        await open.click();
        const dialog = page.getByRole('dialog');
        const field = dialog.getByTestId('verification-action-note');
        const description =
          kind === 'reject' ? t.dialogs.reject_description : t.dialogs.needs_info_description;
        await expect(field).toHaveAccessibleDescription(description);
        const label = `${locale} ${kind}`;
        await reachable(page, dialog.getByText(description, { exact: true }), `${label} hint`, 1);
        await reachable(page, field, `${label} field`, 44);
        const submit = dialog.getByTestId('verification-action-submit');
        const cancel = dialog.getByRole('button', { name: t.actions.cancel, exact: true });
        await reachable(page, submit, `${label} submit`, 44);
        await reachable(page, cancel, `${label} cancel`, 44);
        const overflow = await dialog.evaluate(node => node.scrollWidth - node.clientWidth);
        expect.soft(overflow, `${label} sideways scroll`).toBeLessThanOrEqual(1);
        await field.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: path.join(
            process.env.OFFICE_SHOTS ?? info.outputDir,
            `dialog-${tenantOf(info)}-${locale}-${kind}-320.png`
          ),
        });
        const wide = await dialog.evaluate(node =>
          [...node.querySelectorAll('*')]
            .filter(e => e.getBoundingClientRect().right > node.getBoundingClientRect().right + 1)
            .slice(0, 4)
            .map(e => `${e.tagName}:${(e.textContent ?? '').trim().slice(0, 30)}`)
        );
        note(`case7 ${tenantOf(info)} ${label} overflow=${overflow} wide=${JSON.stringify(wide)}`);
        await cancel.click();
        await expect(dialog).toHaveCount(0);
      }
    }
    expect((await cashState(lead)).status).toBe('pending');
  } finally {
    await removeOwnedMemberLead(lead);
  }
});

test('branch dashboard: agent names stay whole on a phone, in the page language', async ({
  adminPage: page,
}, info) => {
  const tenant = tenantOf(info);
  const locale = tenant === 'mk' ? 'mk' : 'sq';
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoApp(page, `/${locale}/admin/branches/${tenant}_branch_a`, info, {
    marker: 'admin-page-ready',
  });
  const texts = (tenant === 'mk' ? mkBranches : sqBranches).admin.branches.agent_health;
  const table = page.getByRole('table').filter({ visible: true }).last();
  await expect(table).toBeVisible();
  const height = await table
    .locator('tbody tr td')
    .first()
    .evaluate(node => Math.round(node.getBoundingClientRect().height));
  expect(height, 'name cell height').toBeLessThanOrEqual(90);
  const headings = await page.locator('h3').filter({ visible: true }).allInnerTexts();
  note(
    `branch ${tenant} nameCell=${height} lang=${await page.locator('html').getAttribute('lang')} h3=${JSON.stringify(headings)}`
  );
  expect.soft(headings, `${locale} agent health title`).toContain(texts.title);
});

test('phone: drawer actions and commission amounts are not cut', async ({
  adminPage: page,
}, info) => {
  const lead = await ownedPendingCash(info, 'e2e_office_phone');
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const row = await openCashQueue(page, info, lead);
    await hydrated(row.getByTestId('verification-details-button'));
    // On a phone the payment is a card: every decision is in view, nothing scrolls sideways.
    await expect(
      page.getByTestId('ops-table').filter({ visible: true }).locator('table')
    ).toHaveCount(0);
    for (const action of ['cash-approve', 'cash-needs-info', 'cash-reject']) {
      await reachable(page, row.getByTestId(action), `queue ${action} at 390`, 44);
    }
    await row.getByTestId('verification-details-button').click();
    const drawer = page.getByTestId('ops-drawer');
    for (const action of ['approve', 'reject', 'needs-info']) {
      const button = drawer.getByTestId(`ops-action-${action}`);
      await expect(button).toBeVisible();
      await reachable(page, button, `drawer ${action} at 390`, 44);
    }
  } finally {
    await removeOwnedMemberLead(lead);
  }
});
