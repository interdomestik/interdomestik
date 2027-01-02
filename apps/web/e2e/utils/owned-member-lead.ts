import {
  db,
  dbAdmin,
  E2E_USERS,
  eq,
  leadPaymentAttempts,
  memberLeads,
  user,
} from '@interdomestik/database';
import { expect } from '@playwright/test';
import { insertLinkedCashAttempt } from '../../../../packages/database/test/linked-cash-sale.fixture';
import { removeFixtureLeadSales } from '../../../../packages/database/test/sale-cleanup.fixture';

export type OwnedLead = { id: string; email: string };

/**
 * Inserts a `new` member lead owned by the seeded agent of `tenant`, in that agent's branch, so a
 * test reads or drives a lead whose state no other test depends on.
 *
 * `idPrefix` must stay outside the seed cleanup prefixes (`golden_`, `pack_ks_`, `member_`): a
 * converted lead keeps app-created rows (attempt, member) that the prefix cleanup does not own, and
 * the reseed would not remove the member it was converted into. Callers remove the lead with
 * `removeOwnedMemberLead`.
 */
export async function insertOwnedMemberLead(
  tenant: 'ks' | 'mk',
  idPrefix: string,
  lastName: string
): Promise<OwnedLead> {
  const agentEmail = tenant === 'mk' ? E2E_USERS.MK_AGENT.email : E2E_USERS.KS_AGENT.email;
  const agent = await db.query.user.findFirst({ where: eq(user.email, agentEmail) });
  expect(agent?.branchId, `seeded ${tenant} agent with a branch`).toBeTruthy();
  const id = `${idPrefix}_${tenant}_${Date.now()}`;
  const email = `${id}@example.com`;
  await db.insert(memberLeads).values({
    id,
    tenantId: agent!.tenantId,
    branchId: agent!.branchId!,
    agentId: agent!.id,
    firstName: 'E2E',
    lastName,
    email,
    phone: '+38970888888',
    status: 'new',
    // An agent-captured lead carries the consent its agent recorded (member_leads_consent_check).
    consentNoticeVersion: 'e2e-agent-notice-v1',
    consentCapturedAt: new Date(),
    consentCapturedBy: agent!.id,
    captureChannel: 'agent_assisted',
  });
  return { id, email };
}

/**
 * The pending cash payment of an owned lead, as the agent's submission leaves it: linked to a
 * recorded sale, so that it can be approved. Tests that only list or refuse a payment insert an
 * unlinked row instead.
 */
export async function insertOwnedSaleCash({ id }: OwnedLead): Promise<string> {
  const attemptId = `${id}_attempt`;
  await insertLinkedCashAttempt(dbAdmin.$client, { attemptId, leadId: id });
  await db.update(memberLeads).set({ status: 'payment_pending' }).where(eq(memberLeads.id, id));
  return attemptId;
}

const convertedMemberId = (lead: OwnedLead) => `${lead.id}_member`;

/** Makes the lead a paid (cash) member who was invited and has not activated the account yet. */
export async function convertOwnedMemberLead({ id, email }: OwnedLead): Promise<void> {
  const [owner] = await db.select().from(memberLeads).where(eq(memberLeads.id, id));
  const memberId = convertedMemberId({ id, email });
  const now = new Date();
  await db.insert(user).values({
    id: memberId,
    tenantId: owner.tenantId,
    branchId: owner.branchId,
    name: id,
    email,
    role: 'member',
    emailVerified: false,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(leadPaymentAttempts).values({
    id: `${id}_attempt`,
    tenantId: owner.tenantId,
    leadId: id,
    method: 'cash',
    status: 'succeeded',
    amount: 15000,
  });
  await db
    .update(memberLeads)
    .set({ status: 'converted', convertedUserId: memberId })
    .where(eq(memberLeads.id, id));
}

/** The member activates the account elsewhere. */
export async function activateConvertedMember(lead: OwnedLead): Promise<void> {
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.id, convertedMemberId(lead)));
}

/**
 * Removes an owned lead and every row the app derived from it: its payment attempts, the recorded
 * sale they are linked to and, when it was converted, the member's card, subscription and user. One
 * transaction, so a failure leaves the graph whole for the next attempt instead of half-deleted.
 */
export async function removeOwnedMemberLead(lead: OwnedLead | undefined): Promise<void> {
  if (!lead) return;
  await dbAdmin.$client.begin(async tx => {
    const [row] = await tx<{ member_id: string | null }[]>`
      select converted_user_id as member_id from member_leads where id = ${lead.id}`;
    await removeFixtureLeadSales(tx, [lead.id]);
    await tx`delete from member_leads where id = ${lead.id}`;
    const memberId = row?.member_id;
    if (!memberId) return;
    await tx`delete from membership_cards where user_id = ${memberId}`;
    await tx`delete from subscriptions where user_id = ${memberId}`;
    await tx`delete from "user" where id = ${memberId}`;
  });
}
