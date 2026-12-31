import { and, eq, issueTenantMemberNumber, type TenantTransaction } from '@interdomestik/database';
import {
  createAgentAssistedOwnershipAttribution,
  createCashAnnualMembershipFulfillment,
  resolveCanonicalMembershipPlanState,
  revokeAgentClientReadScope,
} from '@interdomestik/domain-membership-billing';
import { lastCoveredDay } from '@interdomestik/domain-membership-billing/membership-calendar';
import { lockLeadCashSaleInTx } from '@interdomestik/domain-membership-billing/payment-port/compose';
import {
  leadPaymentAttempts,
  memberLeads,
  membershipCards,
  subscriptions,
  user as userTable,
} from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { nanoid } from 'nanoid';
import { cashOperator, requireCashOperatorAccess } from './cash-operator';
import { MemberEmailConflictError } from './member-email-conflict';
import { assertLeadSalesOpen } from './sales-admission';

export * from './converted-last-day';
export * from './member-email-conflict';

export interface ConvertLeadResult {
  userId: string;
  /** The committed member email (trimmed, lowercased): the only recipient of the invite. */
  email: string;
  memberNumber: string | null;
  subscriptionId: string;
  /** The last covered Skopje day (YYYY-MM-DD) of the stored membership, named at the sale. */
  lastCoveredDay: string;
}

type LeadConversionAdmission = { kind: 'verified_cash'; attemptId: string } | { kind: 'check' };

// Only the email uniqueness indexes on "user" are a member email conflict; every other unique
// violation (card number, member number, ids) stays a plain failure.
const MEMBER_EMAIL_UNIQUE_INDEXES = new Set(['user_email_unique', 'user_email_lower_unique']);

function isMemberEmailUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    const pg = current as { code?: unknown; constraint_name?: unknown; cause?: unknown };
    if (pg.code === '23505') return MEMBER_EMAIL_UNIQUE_INDEXES.has(String(pg.constraint_name));
    current = pg.cause;
  }
  return false;
}

type LeadConversionState = Pick<typeof memberLeads.$inferSelect, 'status' | 'convertedUserId'>;

function isLeadAlreadyConverted(lead: LeadConversionState): boolean {
  return lead.convertedUserId != null || lead.status === 'converted';
}

function resolveLeadConversionPlanId(planId?: string): string {
  const normalizedPlanId = planId?.trim();
  if (!normalizedPlanId || normalizedPlanId === 'monthly_std') {
    return 'standard';
  }

  return normalizedPlanId;
}

async function verifiedCashSale(
  tx: TenantTransaction,
  tenantId: string,
  leadId: string,
  attemptId: string
) {
  const attempt = await tx.query.leadPaymentAttempts.findFirst({
    columns: {
      leadId: true,
      method: true,
      status: true,
      verifiedBy: true,
      verifiedAt: true,
      saleId: true,
      amount: true,
      currency: true,
    },
    where: and(eq(leadPaymentAttempts.tenantId, tenantId), eq(leadPaymentAttempts.id, attemptId)),
  });
  if (
    attempt?.leadId !== leadId ||
    attempt.method !== 'cash' ||
    attempt.status !== 'succeeded' ||
    !attempt.verifiedBy ||
    !attempt.verifiedAt
  )
    throw new Error('Lead payment is not verified');

  // A null link can only survive from a historical insert. Fresh approval cannot verify it.
  if (attempt.saleId === null) return null;
  const sale = await lockLeadCashSaleInTx(tx, tenantId, attempt);
  if (!sale) throw new Error('Lead payment is not verified');
  return sale;
}

export async function hasTenantLeadForConversion(
  authority: TenantAuthority,
  args: { leadId: string }
): Promise<boolean> {
  const { tenantId } = readTenantAuthority(authority);
  // db-access-guard: tenant-scoped -- reason: lead ownership is constrained by the authority tenant in the query predicate
  const lead = await withTenantAuthority(authority, tx =>
    tx.query.memberLeads.findFirst({
      where: (l, { eq, and }) => and(eq(l.id, args.leadId), eq(l.tenantId, tenantId)),
      columns: { id: true },
    })
  );

  return Boolean(lead);
}

export async function convertLeadToMember(
  authority: TenantAuthority,
  args: { leadId: string; planId?: string; admission: LeadConversionAdmission }
): Promise<ConvertLeadResult | null> {
  const { admission, leadId } = args;
  const { tenantId } = readTenantAuthority(authority);
  const operator = admission?.kind === 'verified_cash' ? cashOperator(authority) : null;

  const lead = await withTenantAuthority(authority, tx =>
    tx.query.memberLeads.findFirst({
      where: (l, { eq, and }) => and(eq(l.id, leadId), eq(l.tenantId, tenantId)),
    })
  );

  if (!lead) throw new Error('Lead not found');
  // A lead row outside the authority's tenant is never converted.
  if (lead.tenantId !== tenantId) throw new Error('Lead not found');
  if (operator) requireCashOperatorAccess(operator, lead);
  if (isLeadAlreadyConverted(lead)) return null; // Already done (idempotency)

  const userId = `usr_${nanoid()}`;
  const email = lead.email.trim().toLowerCase();
  const now = new Date();
  // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
  const converted = await withTenantAuthority(authority, async tx => {
    // A concurrent approval of the same lead waits here and then sees it converted, so a replay
    // returns no result instead of reporting the member it just created as an email conflict.
    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    const [locked] = await tx
      .select({
        status: memberLeads.status,
        convertedUserId: memberLeads.convertedUserId,
        branchId: memberLeads.branchId,
        agentId: memberLeads.agentId,
      })
      .from(memberLeads)
      .where(and(eq(memberLeads.id, leadId), eq(memberLeads.tenantId, tenantId)))
      .for('update');
    if (!locked) return null;
    if (operator) requireCashOperatorAccess(operator, locked);
    if (isLeadAlreadyConverted(locked)) return null;

    if (admission?.kind === 'check') {
      await assertLeadSalesOpen(tx, tenantId);
      throw new Error('Lead payment is not verified');
    }
    if (admission?.kind !== 'verified_cash')
      throw new Error('Lead conversion admission is required');
    if (locked.status !== 'paid') throw new Error('Lead payment is not verified');
    const sale = await verifiedCashSale(tx, tenantId, leadId, admission.attemptId);
    const plan = sale
      ? { planId: sale.tier, planKey: sale.planId }
      : await resolveCanonicalMembershipPlanState(
          { authority, planId: resolveLeadConversionPlanId(args.planId) },
          tx
        );
    const annualMembershipState = createCashAnnualMembershipFulfillment(
      plan.planId,
      now,
      plan.planKey
    );

    // A. Insert User with role='member'
    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    await tx.insert(userTable).values({
      id: userId,
      tenantId: tenantId,
      email,
      name: `${lead.firstName} ${lead.lastName}`,
      role: 'member',
      // Unverified: conversion does not prove the mailbox; the invite lets the member set a password (ACQ-2b2).
      emailVerified: false,
      ...(locked.agentId ? createAgentAssistedOwnershipAttribution(locked.agentId) : {}),
      createdAt: now,
      updatedAt: now,
      branchId: locked.branchId,
    });

    // C. Create Subscription
    const subscriptionId = sale ? `sub_sale_${sale.id}` : `sub_${nanoid()}`;
    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    await tx.insert(subscriptions).values({
      id: subscriptionId,
      tenantId: tenantId,
      userId,
      agentId: locked.agentId,
      branchId: locked.branchId,
      ...annualMembershipState,
      createdAt: now,
      updatedAt: now,
    });

    await revokeAgentClientReadScope(tx, { tenantId: tenantId, memberId: userId });

    // D. Issue Membership Card
    const cardNumber = `MEM-${nanoid(8).toUpperCase()}`;
    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    await tx.insert(membershipCards).values({
      id: `card_${nanoid()}`,
      tenantId: tenantId,
      userId,
      subscriptionId,
      status: 'active',
      cardNumber,
      qrCodeToken: nanoid(32),
      issuedAt: now,
    });

    // E. Update Lead status
    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    await tx
      .update(memberLeads)
      .set({ status: 'converted', convertedUserId: userId, updatedAt: now })
      .where(and(eq(memberLeads.id, leadId), eq(memberLeads.tenantId, tenantId)));

    return {
      userId,
      subscriptionId,
      lastCoveredDay: lastCoveredDay(annualMembershipState.currentPeriodEnd),
    };
  }).catch(error => {
    // The transaction has rolled back: no user, subscription or card of this attempt remains.
    if (isMemberEmailUniqueViolation(error)) throw new MemberEmailConflictError();
    throw error;
  });
  if (!converted) return null;

  // The global member number is issued for the committed member on its own connection; a member
  // left without one is completed by the session self-heal.
  const issued = await issueTenantMemberNumber(authority, { userId, joinedAt: now }).catch(
    error => {
      console.error('Member number issuance failed:', error);
      return null;
    }
  );
  return {
    ...converted,
    email,
    memberNumber: issued?.memberNumber ?? null,
  };
}
