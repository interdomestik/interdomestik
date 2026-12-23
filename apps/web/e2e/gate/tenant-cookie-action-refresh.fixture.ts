import {
  agentClients,
  and,
  branches,
  claimMessages,
  claims,
  db,
  E2E_USERS,
  eq,
  inArray,
  memberNotes,
  sponsorHandoverCharges,
  sponsorHandoverIntents,
  subscriptions,
  supportHandoffs,
  user,
} from '@interdomestik/database';
import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import {
  crmLeads,
  crmTaskHistory,
  crmTasks,
  officeAgentContactRequests,
} from '@interdomestik/database/schema';
import type { TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { expect } from '../fixtures/auth.fixture';

export const isMk = (info: TestInfo) => info.project.name.includes('mk');
/** One synthetic member with an assigned case, an unread message, an open request and a lead. */
export async function withRefreshFixture(
  info: TestInfo,
  run: (fixture: {
    claimId: string;
    email: string;
    handoffSubject: string;
    leadId: string;
    memberId: string;
    messageId: string;
    staffId: string;
    tenantId: string;
  }) => Promise<void>
): Promise<void> {
  const seeded = isMk(info)
    ? { staff: E2E_USERS.MK_STAFF, agent: E2E_USERS.MK_AGENT }
    : { staff: E2E_USERS.KS_STAFF, agent: E2E_USERS.KS_AGENT };
  const [staff, agent] = await Promise.all(
    [seeded.staff, seeded.agent].map(({ email }) =>
      db.query.user.findFirst({ where: eq(user.email, email) })
    )
  );
  if (!staff?.branchId || !agent?.branchId) throw new Error('Expected seeded staff and agent');
  const { branchId, tenantId } = staff;
  const memberId = `refresh-${randomUUID()}`;
  const email = `${memberId}@example.test`;
  const claimId = `${memberId}-claim`;
  const leadId = `${memberId}-lead`;
  const messageId = `${memberId}-message`;
  const now = new Date();
  try {
    await db.insert(user).values({
      id: memberId,
      tenantId,
      branchId,
      agentId: agent.id,
      name: memberId,
      email,
      role: 'member',
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(agentClients).values({
      id: `${memberId}-link`,
      tenantId,
      agentId: agent.id,
      memberId,
      status: 'active',
    });
    await db.insert(claims).values({
      id: claimId,
      tenantId,
      accessTenantId: tenantId,
      branchId,
      userId: memberId,
      staffId: staff.id,
      agentId: agent.id,
      title: claimId,
      claimNumber: claimId,
      companyName: 'Synthetic refresh fixture',
      category: 'vehicle',
      ...claimLifecycleFieldsForStatus('verification'),
    });
    await db.insert(claimMessages).values({
      id: messageId,
      tenantId,
      claimId,
      senderId: memberId,
      content: messageId,
      isInternal: false,
      createdAt: now,
    });
    await db.insert(supportHandoffs).values({
      id: `${memberId}-handoff`,
      tenantId,
      memberId,
      branchId,
      subject: memberId,
      message: 'Synthetic support request',
      urgency: 'normal',
      trustRisk: 'low',
    });
    await db.insert(crmLeads).values({
      id: leadId,
      tenantId,
      agentId: agent.id,
      branchId: agent.branchId,
      type: 'business',
      fullName: leadId,
      companyName: leadId,
      phone: '+38344123123',
      email,
      source: 'e2e',
      stage: 'new',
    });
    await run({
      claimId,
      email,
      handoffSubject: memberId,
      leadId,
      memberId,
      messageId,
      staffId: staff.id,
      tenantId,
    });
  } finally {
    await db.transaction(async tx => {
      const tasks = await tx
        .select({ id: crmTasks.id })
        .from(crmTasks)
        .where(eq(crmTasks.subjectId, leadId));
      const taskIds = tasks.map(task => task.id);
      if (taskIds.length > 0) {
        await tx.delete(crmTaskHistory).where(inArray(crmTaskHistory.taskId, taskIds));
        await tx.delete(crmTasks).where(inArray(crmTasks.id, taskIds));
      }
      await tx.delete(crmLeads).where(eq(crmLeads.id, leadId));
      await tx.delete(supportHandoffs).where(eq(supportHandoffs.memberId, memberId));
      await tx
        .delete(officeAgentContactRequests)
        .where(eq(officeAgentContactRequests.memberId, memberId));
      await tx
        .delete(sponsorHandoverCharges)
        .where(eq(sponsorHandoverCharges.intentId, `${memberId}-intent`));
      await tx.delete(sponsorHandoverIntents).where(eq(sponsorHandoverIntents.userId, memberId));
      await tx.delete(subscriptions).where(eq(subscriptions.userId, memberId));
      await tx.delete(memberNotes).where(eq(memberNotes.memberId, memberId));
      await tx.delete(claimMessages).where(eq(claimMessages.claimId, claimId));
      await tx.delete(claims).where(eq(claims.id, claimId));
      await tx.delete(agentClients).where(eq(agentClients.memberId, memberId));
      await tx.delete(user).where(eq(user.id, memberId));
    });
  }
}

/** A colleague accepts the request while this queue is open. */
export async function acceptElsewhere(subject: string): Promise<void> {
  const [handoff] = await db
    .update(supportHandoffs)
    .set({ status: 'accepted', lifecycleVersion: 1 })
    .where(and(eq(supportHandoffs.subject, subject), eq(supportHandoffs.status, 'open')))
    .returning({ id: supportHandoffs.id });
  expect(handoff, 'the colleague accepts first').toBeTruthy();
}

export async function isRead(messageId: string): Promise<boolean> {
  const row = await db.query.claimMessages.findFirst({ where: eq(claimMessages.id, messageId) });
  return row?.readAt != null;
}

/** Two found charges of one handover: one is acknowledged, the other shows that the list loaded. */
export async function seedCharges(member: {
  memberId: string;
  tenantId: string;
}): Promise<readonly [string, string]> {
  const { memberId, tenantId } = member;
  const subscriptionId = `${memberId}-subscription`;
  const intentId = `${memberId}-intent`;
  const charges = [`${memberId}-charge-a`, `${memberId}-charge-b`] as const;
  await db.insert(subscriptions).values({
    id: subscriptionId,
    tenantId,
    userId: memberId,
    planId: 'standard',
    status: 'active',
    provider: 'paddle',
    providerSubscriptionId: `sub_${memberId}`,
  });
  await db.insert(sponsorHandoverIntents).values({
    id: intentId,
    tenantId,
    userId: memberId,
    subscriptionId,
    providerSubscriptionId: `sub_${memberId}`,
    state: 'staff_review',
  });
  await db.insert(sponsorHandoverCharges).values(
    charges.map(id => ({
      id,
      tenantId,
      intentId,
      providerTransactionId: `txn_${id}`,
      billingPeriodStartsAt: new Date().toISOString(),
    }))
  );
  return charges;
}

/** Notes of a staff member on the case; each one uses its text as its id. */
export async function addMemberNotes(
  member: { memberId: string; staffId: string; tenantId: string },
  contents: readonly string[]
): Promise<void> {
  const { memberId, staffId, tenantId } = member;
  await db
    .insert(memberNotes)
    .values(
      contents.map(content => ({ id: content, tenantId, memberId, authorId: staffId, content }))
    );
}

export async function contactOutcomes(memberId: string): Promise<(string | null)[]> {
  const rows = await db
    .select({ outcome: officeAgentContactRequests.outcome })
    .from(officeAgentContactRequests)
    .where(eq(officeAgentContactRequests.memberId, memberId));
  return rows.map(row => row.outcome).sort((a, b) => (a ?? '').localeCompare(b ?? ''));
}

export async function removeBranch(name: string): Promise<void> {
  await db.delete(branches).where(eq(branches.name, name));
}
