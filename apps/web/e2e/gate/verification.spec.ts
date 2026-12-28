import { and, eq, inArray } from 'drizzle-orm';
import { writeBrowserProof } from './test/browser-proof';
import { randomUUID } from 'node:crypto';
import {
  auditLog,
  dbAdmin,
  leadPaymentAttempts as attempts,
  memberLeads,
  notifications,
  notificationPreviewRestrictions as flags,
} from '@interdomestik/database';
import { signInFixtureAgent, withAgentMessageFixture } from './agent-message-visibility.fixture';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

test.describe('Admin Verification Queue (Cash)', () => {
  test('Tenant Admin sees an open cash request with its decision actions', async ({
    page,
    loginAs,
  }, testInfo) => {
    // 1. Login as Tenant Admin
    await loginAs('admin');

    // 2. Navigate to Leads / Verification
    await gotoApp(page, routes.adminLeads(testInfo), testInfo, { marker: 'verification-ops-page' });

    // 3. Verify Page Title
    await expect(
      page.getByRole('heading', {
        name: /Verifikimi|Payment Verification|Lead Payment|Верификација/i,
      })
    ).toBeVisible();

    // 4. The golden seed gives every tenant open cash requests, so a queue row is required: an
    // empty queue fails here instead of passing as an accepted state.
    const row = page.getByTestId('cash-verification-row').filter({ visible: true }).first();
    await expect(row).toBeVisible();
    await expect(row.getByTestId('cash-approve')).toBeVisible();
    await expect(row.getByTestId('cash-needs-info')).toBeVisible();
    await expect(row.getByTestId('cash-reject')).toBeVisible();
  });

  test('on a phone every row button can be pressed where it is shown', async ({
    page,
    loginAs,
  }, testInfo) => {
    await loginAs('admin');
    await page.setViewportSize({ width: 320, height: 700 });
    await gotoApp(page, routes.adminLeads(testInfo), testInfo, { marker: 'verification-ops-page' });
    const buttons = page.getByTestId('cash-verification-row').locator('button');
    // The server sends the table; the rows of a phone come with the page's own script.
    await expect(page.getByTestId('ops-table').locator('table')).toHaveCount(0);
    await expect(buttons.first()).toBeVisible();

    const covered = await buttons.evaluateAll(all =>
      all.flatMap(button => {
        button.scrollIntoView({ block: 'center', behavior: 'instant' });
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return hit && button.contains(hit) ? [] : [button.getAttribute('data-testid')];
      })
    );
    expect(covered).toEqual([]);
  });

  test('on a computer every row keeps its cells under the column names', async ({
    page,
    loginAs,
  }, testInfo) => {
    await loginAs('admin');
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApp(page, routes.adminLeads(testInfo), testInfo, { marker: 'verification-ops-page' });
    const rows = page.getByTestId('cash-verification-row').filter({ visible: true });
    await expect(rows.first()).toBeVisible();

    const heading = await page
      .getByTestId('ops-table')
      .filter({ visible: true })
      .locator('th')
      .first()
      .boundingBox();
    const starts = await rows.evaluateAll(all =>
      all.map(row => Math.round(row.firstElementChild!.getBoundingClientRect().x))
    );
    expect(new Set(starts)).toEqual(new Set([Math.round(heading!.x)]));
  });
});

test('F1 cash decision delivers one restricted notice to the assigned agent', async ({
  adminPage,
  page,
}, info) => {
  await withAgentMessageFixture(info.project.name, async f => {
    const id = 'cash-' + randomUUID();
    const attemptId = id + '-attempt';
    const email = id + '@example.test';
    const tenantId = f.tenantId;
    const noticeRows = () =>
      dbAdmin
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, f.agentId),
            eq(notifications.type, 'payment_verification_update')
          )
        );
    try {
      await dbAdmin.insert(memberLeads).values({
        id,
        tenantId,
        branchId: f.branchId,
        agentId: f.agentId,
        email,
        firstName: 'Synthetic',
        lastName: 'Cash',
        phone: '+38349000000',
        status: 'payment_pending',
        consentNoticeVersion: 'e2e-agent-notice-v1',
        consentCapturedAt: new Date(),
        consentCapturedBy: f.agentId,
        captureChannel: 'agent_assisted',
      });
      await dbAdmin.insert(attempts).values({
        id: attemptId,
        leadId: id,
        tenantId,
        method: 'cash',
        status: 'pending',
        amount: 2000,
      });
      expect(await noticeRows()).toEqual([]);
      await gotoApp(adminPage, '/admin/leads?' + new URLSearchParams({ query: email }), info, {
        marker: 'verification-ops-page',
      });
      const row = adminPage
        .getByTestId('cash-verification-row')
        .filter({ visible: true })
        .filter({ has: adminPage.getByText(email, { exact: true }) });
      await expect(row).toHaveCount(1);
      await row.getByTestId('cash-needs-info').click();
      await adminPage.getByTestId('verification-action-note').fill('Clarify receipt');
      writeBrowserProof(
        process.env.F1_BROWSER_DIR,
        'attempt.json',
        JSON.stringify({ attemptId, agentId: f.agentId })
      );
      await adminPage.getByTestId('verification-action-submit').click();
      await expect.poll(async () => (await noticeRows()).length, { timeout: 20000 }).toBe(1);
      const [notice] = await noticeRows();
      expect(notice).toMatchObject({ tenantId, actionUrl: '/agent/leads' });
      expect(await dbAdmin.select().from(flags).where(eq(flags.notificationId, notice.id))).toEqual(
        [{ notificationId: notice.id, tenantId, restricted: true }]
      );
      expect(await dbAdmin.select().from(attempts).where(eq(attempts.id, attemptId))).toMatchObject(
        [{ status: 'needs_info', verificationNote: 'Clarify receipt' }]
      );
      expect(
        await dbAdmin.select().from(auditLog).where(eq(auditLog.entityId, attemptId))
      ).toMatchObject([
        { action: 'VERIFY_PAYMENT_NEEDS_INFO', metadata: { note: 'Clarify receipt' } },
      ]);
      await signInFixtureAgent(page, info, f.email, f.agentId);
      await gotoApp(page, routes.agentWorkspace(info), info, { marker: 'agent-pro-shell' });
      await page.getByTestId('notification-center-trigger').filter({ visible: true }).click();
      await expect(
        page.getByTestId('notification-item-payment_verification_update').filter({ visible: true })
      ).toHaveCount(1);
      expect(await noticeRows()).toHaveLength(1);
      writeBrowserProof(process.env.F1_BROWSER_DIR, 'completed', 'cash');
    } finally {
      const rows = await noticeRows();
      if (rows.length)
        await dbAdmin.delete(flags).where(
          inArray(
            flags.notificationId,
            rows.map(n => n.id)
          )
        );
      await dbAdmin.delete(notifications).where(eq(notifications.userId, f.agentId));
      await dbAdmin.delete(auditLog).where(eq(auditLog.entityId, attemptId));
      await dbAdmin.delete(attempts).where(eq(attempts.id, attemptId));
      await dbAdmin.delete(memberLeads).where(eq(memberLeads.id, id));
    }
  });
});
