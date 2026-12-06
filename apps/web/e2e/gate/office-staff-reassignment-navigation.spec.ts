import { and, auditLog, claims, db, E2E_USER_IDS, E2E_USERS, eq } from '@interdomestik/database';
import { expect, test } from '@playwright/test';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { createDoorClaim, removeDoorClaim } from '../fixtures/one-door-data.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { isKsGateProject, isMkGateProject } from './gate-project-identity';
import { requireSeededHost, signInAs } from './nine-role-actor';
import { isLocalOfficeHttpUrl, requireOfficeDatabase } from './office-mk-document.fixture';

const scenarios = [
  {
    name: 'branchless staff returns to the queue when reassignment removes access',
    project: isKsGateProject,
    member: 'KS_MEMBER',
    sender: 'KS_STAFF_UNASSIGNED',
    target: 'KS_STAFF',
    retainsRead: false,
  },
  {
    name: 'same-branch staff stays on the refreshed case without assigned-only documents',
    project: isMkGateProject,
    member: 'MK_MEMBER',
    sender: 'MK_STAFF',
    target: 'MK_STAFF_2',
    retainsRead: true,
  },
] as const;

for (const scenario of scenarios) {
  test(scenario.name, async ({ page }, info) => {
    requireSeededHost(info, scenario.project, 120_000);
    const { origin } = getProjectUrlInfo(info, null);
    info.skip(!isLocalOfficeHttpUrl(origin), 'Synthetic assignment requires the local office DB');
    requireOfficeDatabase(origin);

    const sender = E2E_USER_IDS[scenario.sender];
    const target = E2E_USER_IDS[scenario.target];
    const claim = await createDoorClaim(scenario.member, { staffId: sender });
    const detailPath = routes.staffClaimDetail(claim.id, info);
    const scope = and(eq(claims.tenantId, claim.tenantId), eq(claims.id, claim.id));
    const assignments = and(
      eq(auditLog.tenantId, claim.tenantId),
      eq(auditLog.entityId, claim.id),
      eq(auditLog.action, 'claim.assigned')
    );

    try {
      await signInAs(page, info, scenario.sender, '10.0.79.21');
      await gotoApp(page, detailPath, info, { marker: 'staff-claim-detail-ready' });
      await expect(page.getByTestId('staff-claim-documents')).toBeVisible();
      const select = page.getByTestId('staff-assignment-select');
      const submit = page.getByTestId('staff-assign-claim-button');
      await expect(async () => {
        await select.selectOption(target);
        await expect(submit).toBeEnabled({ timeout: 1_000 });
      }).toPass({ timeout: 10_000 });
      await submit.click();

      if (scenario.retainsRead) {
        await expect(page).toHaveURL(new URL(detailPath, origin).href);
        await expect(page.getByTestId('staff-assignment-current')).toContainText(
          E2E_USERS[scenario.target].name
        );
        await expect(page.getByTestId('staff-claim-detail-ready')).toBeVisible();
        await expect(page.getByTestId('staff-claim-documents')).toHaveCount(0);
      } else {
        await expect(page).toHaveURL(new URL(routes.staffClaims(info), origin).href);
        await expect(page.getByTestId('staff-page-ready')).toBeVisible();
        await expect(page.getByTestId('staff-claim-detail-ready')).toHaveCount(0);
        await gotoApp(page, detailPath, info, { marker: 'not-found-page' });
        await expect(page.getByTestId('not-found-page')).toHaveAttribute(
          'data-not-found-scope',
          'locale-not-found'
        );
        await expect(page.getByTestId('staff-claim-workspace-reference')).toHaveCount(0);
      }

      expect(await db.query.claims.findFirst({ where: scope })).toMatchObject({
        staffId: target,
        assignedById: sender,
      });
      expect(
        await db.select({ actorId: auditLog.actorId }).from(auditLog).where(assignments)
      ).toEqual([{ actorId: sender }]);
    } finally {
      await db.delete(auditLog).where(assignments);
      await removeDoorClaim(claim, false);
    }
  });
}
