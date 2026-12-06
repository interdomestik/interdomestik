import {
  and,
  auditLog,
  claimDocuments,
  claims,
  db,
  E2E_USER_IDS,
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
import { isKsGateProject } from './gate-project-identity';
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
    await expect(page.getByTestId('staff-claim-reassignment-guidance')).toBeVisible();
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
