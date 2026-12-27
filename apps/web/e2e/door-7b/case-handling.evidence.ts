import { openStaffCaseRow } from '../gate/staff-case-disclosures';
import { randomUUID } from 'node:crypto';
import type { Locator } from '@playwright/test';
import { routes } from '../routes';
import { expect, test } from './door.fixture';

async function sendPublicMessage(panel: Locator, text: string) {
  const input = panel.getByTestId('message-input');
  await input.fill(text);
  await panel.getByTestId('send-message-button').click();
  await expect(input).toHaveValue('');
  await expect(panel.getByText(text, { exact: true })).toBeVisible();
}

test('the owning member and assigned staff exchange public messages with staff-only content withheld', async ({
  openDoor,
}) => {
  const { and, claimMessages, db, E2E_CASE_FIXTURES, E2E_MESSAGE_FIXTURES, eq, inArray } =
    await import('@interdomestik/database');
  const anchor = E2E_CASE_FIXTURES.KS_ANCHOR;
  const publicSeed = E2E_MESSAGE_FIXTURES.KS_ANCHOR_PUBLIC.content;
  const privateSeed = E2E_MESSAGE_FIXTURES.KS_ANCHOR_INTERNAL.content;
  const member = await openDoor();
  const memberActor = await member.login('KS_MEMBER', 'sq');
  const path = routes.memberClaimDetail(anchor.id, 'sq');
  await member.visit(path, 'member-claim-detail-messaging');
  const memberPanel = member.page
    .getByTestId('member-claim-detail-messaging')
    .filter({ visible: true })
    .last()
    .getByTestId('messaging-panel');
  await expect(memberPanel.getByText(publicSeed, { exact: true })).toBeVisible();
  await expect(memberPanel.getByText(privateSeed, { exact: true })).toHaveCount(0);
  await expect(memberPanel.getByTestId('internal-note-toggle')).toHaveCount(0);
  const message = `WP-19 member message ${randomUUID()}`;
  await sendPublicMessage(memberPanel, message);

  const staff = await openDoor();
  const staffActor = await staff.login('KS_STAFF', 'sq');
  await staff.visit(routes.staffClaimDetail(anchor.id, 'sq'), 'staff-claim-detail-ready');
  await openStaffCaseRow(staff.page.getByTestId('messaging-panel'));
  const staffPanel = staff.page
    .getByTestId('staff-claim-detail-messaging')
    .getByTestId('messaging-panel');
  await expect(staffPanel.getByText(message, { exact: true })).toBeVisible();
  await expect(staffPanel.getByText(privateSeed, { exact: true })).toBeVisible();
  const reply = `WP-19 staff reply ${randomUUID()}`;
  await sendPublicMessage(staffPanel, reply);
  await member.visit(path, 'member-claim-detail-messaging');
  await expect(memberPanel.getByText(reply, { exact: true })).toBeVisible();
  await expect(memberPanel.getByText(privateSeed, { exact: true })).toHaveCount(0);

  const stored = await db.query.claimMessages.findMany({
    columns: { content: true, isInternal: true, senderId: true },
    where: and(
      eq(claimMessages.tenantId, anchor.tenantId),
      eq(claimMessages.claimId, anchor.id),
      inArray(claimMessages.content, [message, reply])
    ),
  });
  expect(stored).toHaveLength(2);
  expect(stored).toEqual(
    expect.arrayContaining([
      { content: message, isInternal: false, senderId: memberActor.id },
      { content: reply, isInternal: false, senderId: staffActor.id },
    ])
  );

  async function expectMessagingRefused(claimId: string) {
    await member.visit(routes.memberClaimDetail(claimId, 'sq'), 'not-found-page');
    await expect(member.page.getByTestId('not-found-page')).not.toContainText(
      'Something went wrong!'
    );
    await expect(member.page.getByTestId('messaging-panel')).toHaveCount(0);
  }
  await expectMessagingRefused(E2E_CASE_FIXTURES.KS_OTHER_MEMBER.id);
  await expectMessagingRefused(E2E_CASE_FIXTURES.MK_FOREIGN_TENANT.id);
});

test('assigned staff updates the seeded case and a branch manager has read-only handling', async ({
  openDoor,
}) => {
  const { and, claims, claimStageHistory, db, E2E_CASE_FIXTURES, eq } =
    await import('@interdomestik/database');
  const { claimStatusFromLifecycleFields } =
    await import('@interdomestik/database/claim-lifecycle');
  const anchor = E2E_CASE_FIXTURES.KS_ANCHOR;
  const staff = await openDoor();
  const actor = await staff.login('KS_STAFF', 'sq');
  const path = routes.staffClaimDetail(anchor.id, 'sq');
  await staff.visit(path, 'staff-claim-detail-ready');

  const scope = and(eq(claims.id, anchor.id), eq(claims.tenantId, anchor.tenantId));
  const before = await db.query.claims.findFirst({ where: scope });
  if (!before) throw new Error('Golden staff case is missing');
  expect(before.staffId).toBe(actor.id);
  expect(claimStatusFromLifecycleFields(before)).toBe('submitted');
  await expect(staff.page.getByTestId('staff-claim-workspace-reference').first()).toHaveText(
    before.claimNumber || anchor.id
  );

  const manager = await openDoor();
  await manager.login('KS_BRANCH_MANAGER', 'sq');
  await manager.visit(path, 'staff-claim-detail-ready');
  await expect(manager.page.getByTestId('staff-claim-readonly-notice')).toBeVisible();
  await expect(manager.page.getByTestId('staff-update-claim-button')).toHaveCount(0);
  await expect(manager.page.getByTestId('staff-claim-detail-messaging')).toHaveCount(0);

  const note = `WP-19 staff verification ${randomUUID()}`;
  const handling = staff.page.getByTestId('staff-claim-detail-actions');
  await openStaffCaseRow(handling.getByTestId('staff-update-claim-button'));
  await handling.locator('#claim-status-select').click();
  await staff.page.getByRole('option', { name: 'Verifikim', exact: true }).click();
  await handling.getByLabel('Shënim statusi').fill(note);
  await handling.getByTestId('staff-update-claim-button').click();
  await expect
    .poll(async () => {
      const now = await db.query.claims.findFirst({ where: scope });
      return now && claimStatusFromLifecycleFields(now);
    })
    .toBe('verification');
  expect(
    await db.query.claimStageHistory.findFirst({
      where: and(
        eq(claimStageHistory.claimId, anchor.id),
        eq(claimStageHistory.tenantId, anchor.tenantId),
        eq(claimStageHistory.note, note)
      ),
    })
  ).toMatchObject({ fromStatus: 'submitted', toStatus: 'verification', changedById: actor.id });
});
