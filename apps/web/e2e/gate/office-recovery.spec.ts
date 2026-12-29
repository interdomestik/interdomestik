import {
  and,
  auditLog,
  db,
  E2E_USERS,
  eq,
  inArray,
  memberLeads,
  notificationDeliveries,
  user,
  userLocalePreferences,
} from '@interdomestik/database';
import type { Page } from '@playwright/test';
import mkNav from '../../src/messages/mk/nav.json';
import sqNav from '../../src/messages/sq/nav.json';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { openMobileSidebar } from './test/login-handoff-page';
import { signInAs } from './nine-role-actor';
import { activateRootFontScale } from './staff-case-workspace-presentation';
import { gotoApp } from '../utils/navigation';
import { insertOwnedMemberLead, removeOwnedMemberLead } from '../utils/owned-member-lead';
import {
  countActions,
  doubleClickThroughExit,
  expectNoErrorToast,
  focusOnHeading,
  hydrated,
  note,
  tenantOf,
} from '../utils/office-proof';

/** Office review 3, section 4: case 4 (duplicates, failed messages) and case 9. */
test('case 4: a double click resolves a possible duplicate once', async ({
  agentPage,
  adminPage,
}, info) => {
  test.setTimeout(240_000);
  const tenant = tenantOf(info);
  const existing = await insertOwnedMemberLead(tenant, 'e2e_office_dup', 'Existing');
  const referral = () =>
    db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, 'AGENT_LEAD_POSSIBLE_DUPLICATE'),
          eq(auditLog.entityId, existing.id)
        )
      )
      .then(rows => rows[0]?.id ?? null);
  let referralId: string | null = null;
  try {
    await db.update(memberLeads).set({ status: 'lost' }).where(eq(memberLeads.id, existing.id));
    await gotoApp(agentPage, routes.agentLeads(info), info, { marker: 'agent-leads-pro' });
    const worklist = agentPage.getByTestId('agent-leads-pro').filter({ visible: true });
    const form = agentPage.getByTestId('create-lead-form');
    await expect(async () => {
      await worklist.getByTestId('new-lead-button').click();
      await expect(form).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await form.getByTestId('lead-form-firstname').fill('E2E');
    await form.getByTestId('lead-form-lastname').fill('Duplicate');
    await form.getByTestId('lead-form-email').fill(existing.email.toUpperCase());
    await form.getByTestId('lead-form-phone').fill('+38344777666');
    await form.getByTestId('lead-form-consent').click();
    await form.getByTestId('lead-form-submit').click();
    await expect.poll(referral, { timeout: 15_000 }).not.toBeNull();
    referralId = await referral();

    const sent = countActions(adminPage, '"outcome":"kept_existing"');
    await gotoApp(adminPage, `${routes.adminLeads(info)}?view=duplicates`, info, {
      marker: 'lead-duplicates-page',
    });
    const row = adminPage.getByTestId(`lead-duplicate-${referralId}`).filter({ visible: true });
    const keep = row.getByTestId(`duplicate-keep-${referralId}`);
    await hydrated(keep);
    await keep.click();
    const extra = await doubleClickThroughExit(
      adminPage,
      adminPage.getByTestId('duplicate-confirm-decision')
    );
    await expect(row).toHaveCount(0);
    await expect(adminPage.getByRole('dialog')).toHaveCount(0);
    await expectNoErrorToast(adminPage);
    expect(sent()).toBe(1);
    const resolutions = await db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, 'AGENT_LEAD_DUPLICATE_RESOLVED'),
          eq(auditLog.entityId, referralId!)
        )
      );
    expect(resolutions).toHaveLength(1);
    const focus = await focusOnHeading(adminPage, 'focus after the duplicate row is gone');
    note(`case4 duplicates ${tenant} extraClicks=${extra} focus=${focus}`);
  } finally {
    if (referralId) {
      await db.delete(auditLog).where(inArray(auditLog.entityId, [referralId, existing.id]));
      await db.delete(auditLog).where(eq(auditLog.id, referralId));
    }
    await removeOwnedMemberLead(existing);
  }
});

test('case 4: a double click sends a failed message again once', async ({
  adminPage: page,
}, info) => {
  test.setTimeout(180_000);
  const tenant = tenantOf(info);
  const admin = tenant === 'mk' ? E2E_USERS.MK_ADMIN : E2E_USERS.KS_ADMIN;
  const id = `e2e_office_delivery_${tenant}_${Date.now()}`;
  const [recipient] = await db.select().from(user).where(eq(user.email, admin.email));
  const claim = await db.query.claims.findFirst({
    where: (c, { eq: equals }) => equals(c.tenantId, admin.tenantId),
  });
  expect(claim, `a seeded ${tenant} case`).toBeTruthy();
  const claimId = claim!.id;
  const heldId = `${id}_held`;
  const delivery = {
    id,
    tenantId: admin.tenantId,
    idempotencyKey: id,
    kind: 'claim_submitted',
    channel: 'email',
    recipientUserId: recipient.id,
    claimId,
    facts: {},
    state: 'failed',
    attempts: 8,
    terminalAt: new Date().toISOString(),
    lastErrorCode: 'smtp_pre_acceptance',
  } as const;
  await db
    .insert(notificationDeliveries)
    .values([
      delivery,
      { ...delivery, id: heldId, idempotencyKey: heldId, lastErrorCode: 'transport_failed' },
    ]);
  try {
    const sent = countActions(page, id);
    await gotoApp(page, `/${tenant === 'mk' ? 'mk' : 'sq'}/admin/failed-deliveries`, info, {
      marker: 'failed-deliveries-page',
    });
    await expect(page.getByTestId(`failed-delivery-claim-${heldId}`)).toHaveCount(0);
    const row = page
      .getByTestId('failed-delivery-row')
      .filter({ visible: true })
      .filter({ has: page.getByTestId(`failed-delivery-redrive-${id}`) });
    const send = row.getByTestId(`failed-delivery-redrive-${id}`);
    await hydrated(send);
    await send.click();
    const extra = await doubleClickThroughExit(
      page,
      page.getByTestId('failed-delivery-confirm-redrive')
    );
    await expect(row).toHaveCount(0);
    await expect(
      page.getByTestId('failed-deliveries-result').filter({ visible: true })
    ).not.toBeEmpty();
    // An empty alert region has no size, so assert that no region carries an error message.
    await expect(
      page.getByTestId('failed-deliveries-result-error').filter({ hasText: /\S/ })
    ).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(sent()).toBe(1);
    const [stored] = await db
      .select({ state: notificationDeliveries.state })
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.id, id));
    expect(stored.state).not.toBe('failed');
    const audits = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.entityId, id));
    expect(audits.filter(a => a.action === 'notification.delivery_redriven')).toHaveLength(1);
    const focus = await focusOnHeading(page, 'focus after the failed-message row is gone');
    note(`case4 failed-message ${tenant} extraClicks=${extra} focus=${focus}`);
    await gotoApp(
      page,
      `/${tenant === 'mk' ? 'mk' : 'sq'}/admin/failed-deliveries?status=unconfirmed`,
      info,
      {
        marker: 'failed-deliveries-page',
      }
    );
    const held = page
      .getByTestId('failed-delivery-row')
      .filter({ visible: true })
      .filter({ has: page.getByTestId(`failed-delivery-claim-${heldId}`) });
    await expect(held).toBeVisible();
    await expect(held.getByTestId(`failed-delivery-redrive-${heldId}`)).toHaveCount(0);
  } finally {
    await db.delete(auditLog).where(eq(auditLog.entityId, id));
    await db.delete(notificationDeliveries).where(inArray(notificationDeliveries.id, [id, heldId]));
  }
});

/** With the text at 200 percent the name of the chosen tenant is not cut. */
async function expectWholeTenantName(page: Page) {
  await activateRootFontScale(page, 16);
  for (const width of [320, 390, 900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const choice = page.locator('[data-role-shell-header] [role="combobox"]');
    await expect(choice).toContainText('(KS)');
    const cut = () =>
      choice.evaluate(element => {
        const name = element.querySelector('span')!;
        const shown = getComputedStyle(name);
        const box = element.getBoundingClientRect();
        return {
          name: shown.overflow !== 'visible' && name.scrollWidth > name.clientWidth,
          choice:
            element.scrollWidth > element.clientWidth || box.left < 0 || box.right > innerWidth,
        };
      });
    await expect.poll(cut, `at ${width} px`).toEqual({ name: false, choice: false });
  }
}

test('case 9: super admin keeps the chosen tenant when changing language', async ({
  page,
}, info) => {
  // One seeded super admin exists, on the MK host; the KS project has no such account to sign in.
  test.skip(tenantOf(info) !== 'mk', 'The super admin is seeded on the MK host');
  test.setTimeout(240_000);
  const [root] = await db.select().from(user).where(eq(user.email, E2E_USERS.SUPER_ADMIN.email));
  const before = await db
    .select()
    .from(userLocalePreferences)
    .where(eq(userLocalePreferences.userId, root.id));
  const account = 'button[data-testid="sidebar-user-menu-button"]:visible';
  try {
    await signInAs(page, info, 'SUPER_ADMIN', '10.0.91.9');
    for (const size of ['desktop', 'phone'] as const) {
      await page.setViewportSize(
        size === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }
      );
      await gotoApp(page, `${routes.adminUsers('mk')}?tenantId=tenant_ks`, info, {
        marker: 'admin-users-page',
      });
      for (const [from, to, label, nav] of [
        ['mk', 'sq', 'Shqip', mkNav],
        ['sq', 'mk', 'Македонски', sqNav],
      ] as const) {
        // The computer has the account in the bar, the phone in the sheet of its dock.
        const button =
          size === 'phone'
            ? (await openMobileSidebar(page)).locator(`[data-sidebar="footer"] ${account}`)
            : page.locator(`[data-role-shell-header] ${account}`);
        await expect(button).toHaveCount(1);
        await hydrated(button);
        await button.click();
        await page.getByRole('menuitem', { name: nav.nav.language }).click();
        await page.getByRole('menuitem', { name: label }).click();
        await expect(page).toHaveURL(
          url =>
            url.pathname === `/${to}/admin/users` &&
            url.searchParams.get('tenantId') === 'tenant_ks'
        );
        await expect(page.locator('html')).toHaveAttribute('lang', to);
        note(`case9 ${size} ${from}->${to} ${new URL(page.url()).search}`);
        await page.reload();
        await expect(page.locator('[data-testid="admin-users-page"]:visible')).toHaveCount(1);
      }
    }
    await expectWholeTenantName(page);
  } finally {
    await db.delete(userLocalePreferences).where(eq(userLocalePreferences.userId, root.id));
    if (before.length) await db.insert(userLocalePreferences).values(before);
  }
});
