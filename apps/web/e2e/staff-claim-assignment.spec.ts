import sqClaims from '../src/messages/sq/agent-claims.json';
import mkClaims from '../src/messages/mk/agent-claims.json';
import {
  and,
  auditLog,
  db,
  E2E_USERS,
  E2E_USER_IDS,
  eq,
  notificationDeliveries,
} from '@interdomestik/database';
import { expect, test } from './fixtures/auth.fixture';
import { createDoorClaim, removeDoorClaim } from './fixtures/one-door-data.fixture';
import { requireOfficeDatabase } from './gate/office-mk-document.fixture';
import { openStaffCaseRow } from './gate/staff-case-disclosures';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { settledRegion } from './utils/settled-region';

test.describe('Staff Claim Assignment MVP', () => {
  test('seeded staff can assign a claim manually from the detail page', async ({
    staffPage: page,
  }, testInfo) => {
    requireOfficeDatabase(new URL(page.url()).origin);
    const isMk = routes.getLocale(testInfo) === 'mk';
    // MK has a same-branch colleague. KS staff can take an unassigned case themselves.
    const recipient = isMk ? 'MK_STAFF_2' : 'KS_STAFF';
    const assigneeId = E2E_USER_IDS[recipient];
    const claim = await createDoorClaim(isMk ? 'MK_MEMBER' : 'KS_MEMBER', {
      staffId: isMk ? E2E_USER_IDS.MK_STAFF : null,
    });

    try {
      const detailPath = routes.staffClaimDetail(claim.id, testInfo);
      const query = new URLSearchParams({ search: claim.title });
      await gotoApp(page, `${routes.staffClaims(testInfo)}?${query}`, testInfo, {
        marker: 'staff-page-ready',
      });
      const queue = await settledRegion(page, 'staff-page-ready');
      const link = queue
        .getByTestId('staff-claims-view')
        .and(queue.locator(`a[href="${detailPath}"]`))
        .filter({ visible: true });
      await expect(link).toHaveCount(1);
      await link.click();
      await expect(page).toHaveURL(url => url.pathname === detailPath);

      const detail = await settledRegion(page, 'staff-claim-detail-ready');
      const select = detail.getByTestId('staff-assignment-select');
      const save = detail.getByTestId('staff-assign-claim-button').filter({ visible: true });
      const current = detail.getByTestId('staff-assignment-current').filter({ visible: true });
      await openStaffCaseRow(select);
      const visibleSelect = select.filter({ visible: true });
      await expect(visibleSelect).toBeEnabled();
      await visibleSelect.selectOption(assigneeId);
      await expect(save).toBeEnabled();
      await save.click();
      const label = isMk
        ? mkClaims['agent-claims'].claims.staff_actions.assignment.assigned_to_named.replace(
            '{name}',
            E2E_USERS.MK_STAFF_2.name
          )
        : sqClaims['agent-claims'].claims.staff_actions.assignment.assigned_to_you;
      await expect(current).toHaveText(label);

      await page.reload();
      await settledRegion(page, 'staff-claim-detail-ready');
      await openStaffCaseRow(select);
      await expect(current).toBeVisible();
      await expect(current).toHaveText(label);
      await expect(visibleSelect).toHaveValue(assigneeId);
      await expect(save).toBeDisabled();
      if (isMk) await expect(visibleSelect).toBeDisabled();
    } finally {
      await db
        .delete(notificationDeliveries)
        .where(
          and(
            eq(notificationDeliveries.tenantId, claim.tenantId),
            eq(notificationDeliveries.claimId, claim.id)
          )
        );
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.tenantId, claim.tenantId),
            eq(auditLog.entityId, claim.id),
            eq(auditLog.action, 'claim.assigned')
          )
        );
      await removeDoorClaim(claim, false);
    }
  });
});
