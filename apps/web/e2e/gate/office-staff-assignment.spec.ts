import { openStaffCaseRow } from './staff-case-disclosures';
import {
  and,
  auditLog,
  claimDocuments,
  claims,
  db,
  E2E_USER_IDS,
  E2E_USERS,
  eq,
  notificationDeliveries,
  sql,
} from '@interdomestik/database';
import { expect, test, type Request } from '@playwright/test';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { createDoorClaim, removeDoorClaim } from '../fixtures/one-door-data.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { withContentPayloadCapture } from './content-payload-capture';
import { isKsGateProject, isMkGateProject } from './gate-project-identity';
import { requireSeededHost, signInAs } from './nine-role-actor';
import { isLocalOfficeHttpUrl, requireOfficeDatabase } from './office-mk-document.fixture';

test.use({ trace: 'off' });

function hasExactAssignmentRefusal(body: string): boolean {
  const records = new Map<string, Record<string, unknown>>();
  for (const line of body.split('\n')) {
    const [, id, record] = /^([0-9a-f]+):(\{.*\})$/i.exec(line.trim()) ?? [];
    if (!id || !record) continue;
    try {
      const parsed = JSON.parse(record) as Record<string, unknown>;
      if (records.has(id)) return false;
      records.set(id, parsed);
    } catch {
      continue;
    }
  }

  // Next reads the action result from the root Flight model's `a` field.
  const action = records.get('0')?.a;
  const reference = typeof action === 'string' ? /^\$@([0-9a-f]+)$/i.exec(action)?.[1] : undefined;
  const result = reference ? records.get(reference) : action;
  if (result === null || typeof result !== 'object') return false;
  const refusal = result as Record<string, unknown>;
  return (
    Object.keys(refusal).length === 3 &&
    refusal.success === false &&
    refusal.code === 'FORBIDDEN' &&
    refusal.error === 'Forbidden'
  );
}

test('only staff can submit the mounted office assignment', async ({ browser, page }, info) => {
  requireSeededHost(info, isKsGateProject, 120_000);
  const { origin } = getProjectUrlInfo(info, null);
  info.skip(!isLocalOfficeHttpUrl(origin), 'Hosted checks read only pre-provisioned fixtures');
  requireOfficeDatabase(origin);
  const staffId = E2E_USER_IDS.KS_STAFF;
  const memberId = E2E_USER_IDS.KS_MEMBER;
  const newContext = await browser.newContext({
    baseURL: origin,
    extraHTTPHeaders: info.project.use.extraHTTPHeaders,
  });
  const claim = await createDoorClaim('KS_MEMBER');
  const claimScope = and(eq(claims.tenantId, claim.tenantId), eq(claims.id, claim.id));
  const refusals = and(
    eq(auditLog.actorId, memberId),
    eq(auditLog.action, 'action.refused'),
    eq(auditLog.entityId, 'staffClaims.assign'),
    sql`${auditLog.metadata}->'subject'->>'id' = ${claim.id}`
  );
  const assignments = and(
    eq(auditLog.tenantId, claim.tenantId),
    eq(auditLog.entityId, claim.id),
    eq(auditLog.action, 'claim.assigned')
  );
  const queue = and(
    eq(notificationDeliveries.tenantId, claim.tenantId),
    eq(notificationDeliveries.claimId, claim.id)
  );
  const documents = and(
    eq(claimDocuments.tenantId, claim.tenantId),
    eq(claimDocuments.claimId, claim.id)
  );
  const readClaim = () => db.query.claims.findFirst({ where: claimScope });

  try {
    await signInAs(page, info, 'KS_STAFF', '10.0.79.11');
    await gotoApp(page, routes.staffClaimDetail(claim.id, info), info, {
      marker: 'staff-claim-detail-ready',
    });
    await openStaffCaseRow(page.getByTestId('staff-assignment-select'));
    await expect(
      page.getByTestId('staff-claim-reassignment-guidance').filter({ visible: true })
    ).toHaveCount(1);
    const select = page.getByTestId('staff-assignment-select').filter({ visible: true });
    const assign = page.getByTestId('staff-assign-claim-button').filter({ visible: true });
    await expect(async () => {
      await select.selectOption(staffId);
      await expect(assign).toBeEnabled({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    const payload = JSON.stringify([claim.id, staffId]);
    const staffPath = new URL(page.url()).pathname;
    const matchesAssignment = (url: URL, request: Request) =>
      url.origin === origin &&
      url.pathname === staffPath &&
      request.resourceType() === 'fetch' &&
      request.method() === 'POST' &&
      Boolean(request.headers()['next-action']) &&
      request.postData() === payload;
    const action = await withContentPayloadCapture(
      page,
      { matches: matchesAssignment, sentinels: [] },
      async capture => {
        const [response, finishedRequest] = await Promise.all([
          page.waitForResponse(response =>
            matchesAssignment(new URL(response.url()), response.request())
          ),
          // Keep the staff page mounted until Chromium finishes this response.
          page.waitForEvent('requestfinished', request =>
            matchesAssignment(new URL(request.url()), request)
          ),
          assign.click(),
        ]);
        expect(finishedRequest).toBe(response.request());
        expect(response.status()).toBe(200);
        expect((await capture.checkedPayload(response)).includes('"success":true')).toBe(true);
        await capture.settled();
        expect(capture.checkedPayloadCount).toBe(1);
        return response.request();
      }
    );
    expect(await readClaim()).toMatchObject({ staffId, assignedById: staffId });
    const audit = await db.select({ id: auditLog.id }).from(auditLog).where(assignments);
    expect(audit).toHaveLength(1);
    expect(await db.select({ id: auditLog.id }).from(auditLog).where(refusals)).toEqual([]);
    // Restore this fixture to the same eligible state. A repeated successful assignment can
    // otherwise be a no-op even if the wrong actor reaches the action.
    await db
      .update(claims)
      .set({
        staffId: claim.staffId,
        assignedAt: claim.assignedAt,
        assignedById: claim.assignedById,
        updatedAt: claim.updatedAt,
      })
      .where(claimScope);
    const before = await readClaim();
    expect(before).toMatchObject({ staffId: null, assignedById: null });
    expect(
      await db.select({ id: notificationDeliveries.id }).from(notificationDeliveries).where(queue)
    ).toEqual([]);
    expect(
      await db.select({ id: claimDocuments.id }).from(claimDocuments).where(documents)
    ).toEqual([]);
    const member = await newContext.newPage();
    await signInAs(member, info, 'KS_MEMBER', '10.0.79.12');
    expect(new URL(action.url()).origin).toBe(origin);
    const denied = await member.request.post(action.url(), {
      data: payload,
      headers: {
        Origin: origin,
        'Content-Type': action.headers()['content-type'],
        'Next-Action': action.headers()['next-action'],
      },
      maxRedirects: 0,
    });
    expect(denied.status()).toBe(200);
    const result = await denied.text();
    expect(hasExactAssignmentRefusal(result), 'exact action refusal').toBe(true);
    const hasSignedDelivery =
      /"(?:token|intentToken|uploadIntentToken|signedUrl)"\s*:|\/storage\/v1\/object\/(?:upload\/)?sign\//i.test(
        result
      );
    expect(hasSignedDelivery, 'no signed download or upload response').toBe(false);
    expect(await readClaim()).toEqual(before);
    expect(await db.select({ id: auditLog.id }).from(auditLog).where(assignments)).toEqual(audit);
    expect(await db.select().from(auditLog).where(refusals)).toMatchObject([
      {
        actorId: memberId,
        tenantId: claim.tenantId,
        actorRole: 'member',
        metadata: { basis: 'role', code: 'FORBIDDEN', subject: { type: 'claim', id: claim.id } },
      },
    ]);
    expect(
      await db.select({ id: notificationDeliveries.id }).from(notificationDeliveries).where(queue)
    ).toEqual([]);
    expect(
      await db.select({ id: claimDocuments.id }).from(claimDocuments).where(documents)
    ).toEqual([]);
  } finally {
    await newContext.close();
    await db.delete(auditLog).where(refusals);
    await db.delete(auditLog).where(assignments);
    await db.delete(notificationDeliveries).where(queue);
    await removeDoorClaim(claim, false);
  }
});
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
      await openStaffCaseRow(page.getByTestId('staff-claim-documents'));
      await expect(page.getByTestId('staff-claim-documents').filter({ visible: true })).toHaveCount(
        1
      );
      await openStaffCaseRow(page.getByTestId('staff-assignment-select'));
      const select = page.getByTestId('staff-assignment-select').filter({ visible: true });
      const submit = page.getByTestId('staff-assign-claim-button').filter({ visible: true });
      await expect(async () => {
        await select.selectOption(target);
        await expect(submit).toBeEnabled({ timeout: 1_000 });
      }).toPass({ timeout: 10_000 });
      await submit.click();
      if (scenario.retainsRead) {
        await expect(page).toHaveURL(new URL(detailPath, origin).href);
        await expect(
          page.getByTestId('staff-assignment-current').filter({ visible: true })
        ).toContainText(E2E_USERS[scenario.target].name);
        await expect(
          page.getByTestId('staff-claim-detail-ready').filter({ visible: true })
        ).toHaveCount(1);
        await expect(
          page.getByTestId('staff-claim-documents').filter({ visible: true })
        ).toHaveCount(0);
        await gotoApp(page, detailPath, info, { marker: 'staff-claim-detail-ready' });
        await expect(
          page.getByTestId('staff-claim-detail-ready').filter({ visible: true })
        ).toHaveCount(1);
        await expect(page.getByTestId('staff-claim-documents')).toHaveCount(0);
      } else {
        await expect(page).toHaveURL(new URL(routes.staffClaims(info), origin).href);
        await expect(page.getByTestId('staff-page-ready').filter({ visible: true })).toHaveCount(1);
        await expect(page.getByTestId('staff-claim-detail-ready')).toHaveCount(0);
        await gotoApp(page, detailPath, info, { marker: 'not-found-page' });
        await expect(page.getByTestId('not-found-page').filter({ visible: true })).toHaveAttribute(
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
