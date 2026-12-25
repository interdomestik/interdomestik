import mkLeads from '../../src/messages/mk/admin-leads.json';
import sqLeads from '../../src/messages/sq/admin-leads.json';
import { expect, test } from '../fixtures/auth.fixture';
import { removeOwnedMemberLead } from '../utils/owned-member-lead';
import {
  cashState,
  countActions,
  doubleClickThroughExit,
  expectNoErrorToast,
  FOCUS_ON_THE_WAY,
  restingFocus,
  hydrated,
  note,
  openCashQueue,
  ownedPendingCash,
  tenantOf,
} from '../utils/office-proof';

/** Office review 3, section 4, cases 2 to 4 (drawer approval, note, queue clicks). */
test('case 2: branch manager drawer approval asks first and keeps focus', async ({
  branchManagerPage: page,
}, info) => {
  test.setTimeout(180_000);
  const lead = await ownedPendingCash(info, 'e2e_office_drawer');
  try {
    const sent = countActions(page, '"decision":"approve"');
    const row = await openCashQueue(page, info, lead);
    await hydrated(row.getByTestId('verification-details-button'));
    await row.getByTestId('verification-details-button').click();
    const drawer = page.getByTestId('ops-drawer');
    await expect(drawer).toBeVisible();
    const approve = drawer.getByTestId('ops-action-approve');
    const confirm = page.getByTestId('verification-drawer-confirm-approve');
    const t = (tenantOf(info) === 'mk' ? mkLeads : sqLeads).admin.leads;

    for (const closeWith of ['Escape', 'Cancel'] as const) {
      await approve.focus();
      await page.keyboard.press('Enter');
      await expect(confirm).toBeVisible();
      const question = page.getByRole('dialog').filter({ has: confirm }).last();
      // The question is on top: the pointer at its button reaches the button, not the drawer.
      await confirm.click({ trial: true });
      if (closeWith === 'Escape') await page.keyboard.press('Escape');
      else await question.getByRole('button', { name: t.actions.cancel, exact: true }).click();
      await expect(confirm).toBeHidden();
      await expect(drawer).toBeVisible();
      await expect(approve).toBeFocused();
      expect((await cashState(lead)).status).toBe('pending');
      expect(sent()).toBe(0);
    }

    await approve.click();
    const extra = await doubleClickThroughExit(page, confirm);
    await expect.poll(() => cashState(lead).then(s => s.status)).toBe('succeeded');
    await expect.poll(() => cashState(lead).then(s => s.converted)).toBe(true);
    await expect(row).toHaveCount(0);
    await expectNoErrorToast(page);
    expect(sent()).toBe(1);
    const focus = await restingFocus(page);
    note(`case2+4 drawer ${tenantOf(info)} extraClicks=${extra} focus=${focus}`);
    expect.soft(focus, 'focus after the drawer approval').not.toMatch(FOCUS_ON_THE_WAY);
  } finally {
    await removeOwnedMemberLead(lead);
  }
});

test('case 3: an abandoned refusal note is not stored with the approval', async ({
  branchManagerPage: page,
}, info) => {
  test.setTimeout(180_000);
  const lead = await ownedPendingCash(info, 'e2e_office_note');
  try {
    const t = (tenantOf(info) === 'mk' ? mkLeads : sqLeads).admin.leads;
    const row = await openCashQueue(page, info, lead);
    await hydrated(row.getByTestId('verification-details-button'));
    await row.getByTestId('verification-details-button').click();
    const drawer = page.getByTestId('ops-drawer');
    await drawer.getByTestId('ops-action-reject').click();
    const field = drawer.locator('textarea');
    // Case 8: the note requirement is read with the field.
    await expect(field).toHaveAccessibleDescription(t.dialogs.reject_description);
    await field.fill('Abandoned refusal note that must not be stored.');
    await field.locator('..').getByRole('button', { name: t.actions.cancel, exact: true }).click();
    await expect(field).toHaveCount(0);
    await drawer.getByTestId('ops-action-approve').click();
    await page.getByTestId('verification-drawer-confirm-approve').click();
    await expect.poll(() => cashState(lead).then(s => s.status)).toBe('succeeded');
    await expect.poll(() => cashState(lead).then(s => s.converted)).toBe(true);
    expect((await cashState(lead)).note ?? null).toBeNull();
  } finally {
    await removeOwnedMemberLead(lead);
  }
});

test('case 4: a double click in the queue approves once', async ({ adminPage: page }, info) => {
  test.setTimeout(180_000);
  const lead = await ownedPendingCash(info, 'e2e_office_queue');
  try {
    const sent = countActions(page, '"decision":"approve"');
    const row = await openCashQueue(page, info, lead);
    await hydrated(row.getByTestId('cash-approve'));
    await row.getByTestId('cash-approve').click();
    const confirm = page.getByTestId('verification-action-submit');
    const extra = await doubleClickThroughExit(page, confirm);
    await expect.poll(() => cashState(lead).then(s => s.converted)).toBe(true);
    await expect(row).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectNoErrorToast(page);
    expect(sent()).toBe(1);
    expect((await cashState(lead)).status).toBe('succeeded');
    const focus = await restingFocus(page);
    note(`case4 queue ${tenantOf(info)} extraClicks=${extra} focus=${focus}`);
    expect.soft(focus, 'focus after the queue row is gone').not.toMatch(FOCUS_ON_THE_WAY);
  } finally {
    await removeOwnedMemberLead(lead);
  }
});
