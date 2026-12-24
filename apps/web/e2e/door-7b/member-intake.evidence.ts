import { randomUUID } from 'node:crypto';
import { routes } from '../routes';
import { expect, test } from './door.fixture';

test('KS member previews, saves and submits a case on the door', async ({ openDoor }) => {
  const [{ and, claims, db, eq, freeStartDrafts }, { S3_JOURNEY_INCIDENT_DATE }] =
    await Promise.all([
      import('@interdomestik/database'),
      import('../gate/member-staff-evidence-journey-cleanup.fixture'),
    ]);
  const member = await openDoor();
  const actor = await member.login('KS_MEMBER', 'sq');
  if (!actor.tenantId) throw new Error('The seeded KS member must have a tenant');
  const summary = `WP-19 synthetic intake ${randomUUID()}`;

  await member.visit(routes.memberMembership('sq'), 'membership-page-ready');
  await expect(
    member.page.getByTestId('ops-status-badge').filter({ hasText: /aktiv/i }).first()
  ).toBeVisible();
  await member.visit(routes.memberNewClaim('sq'), 'new-claim-page-ready');
  const intake = member.page.getByTestId('claim-draft-intake').filter({ visible: true }).first();
  const panel = intake.getByTestId('claim-draft-main-panel');
  await expect(intake.getByTestId('claim-draft-category-injury')).toHaveCount(0);
  await intake.getByTestId('claim-draft-category-vehicle').click();
  await intake.getByTestId('claim-draft-category-continue').click();
  await panel.locator('select:has(option[value="collision"])').selectOption('collision');
  await panel.getByLabel('Kur ndodhi?').fill(S3_JOURNEY_INCIDENT_DATE);
  await panel.getByLabel('Kush është pala tjetër?').fill('Synthetic insurer');
  await panel.getByLabel('Çfarë dëshironi të arrini?').selectOption('repair');
  await panel.getByLabel('Përmbledhje e shkurtër').fill(summary);
  await panel.getByRole('button', { name: 'Shikoni përmbledhjen', exact: true }).click();
  await expect(intake.getByTestId('claim-draft-dormant-preview')).toContainText(summary);
  await intake.getByTestId('free-start-save-open').click();
  await expect(intake.getByTestId('free-start-save-status')).toHaveAttribute('data-state', 'saved');

  const draft = await db.query.freeStartDrafts.findFirst({
    where: and(
      eq(freeStartDrafts.ownerUserId, actor.id),
      eq(freeStartDrafts.accessTenantId, actor.tenantId),
      eq(freeStartDrafts.summary, summary)
    ),
  });
  expect(draft).toMatchObject({ tenantId: actor.tenantId, category: 'vehicle' });

  await intake.getByTestId('claim-draft-submit').click();
  const report = intake.getByTestId('claim-created-success');
  await expect(report).toBeVisible();
  await expect(report).toHaveAttribute('data-claim-number', /^CLM-[A-Z0-9]{2,10}-\d{4}-\d{6}$/u);
  const link = report.getByRole('link');
  const href = await link.getAttribute('href');
  const claimId = /^\/sq\/member\/claims\/(fsd_[a-f0-9]{64})$/u.exec(href ?? '')?.[1];
  if (!claimId) throw new Error('The intake report did not link to its submitted case');
  const claim = await db.query.claims.findFirst({ where: eq(claims.id, claimId) });
  expect(claim).toMatchObject({
    tenantId: actor.tenantId,
    accessTenantId: actor.tenantId,
    userId: actor.id,
    claimNumber: await report.getAttribute('data-claim-number'),
    caseLifecycleState: 'submitted',
  });
  expect(claim?.description).toContain(summary);
  await link.click();
  await expect(member.page).toHaveURL(
    new URL(routes.memberClaimDetail(claimId, 'sq'), member.origin).href
  );
  await expect(member.page.getByTestId('member-claim-progress-summary')).toBeVisible();
});
