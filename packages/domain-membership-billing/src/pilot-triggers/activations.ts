import {
  and,
  auditLog,
  eq,
  inArray,
  leadPaymentAttempts,
  memberLeads,
  membershipSales,
  type TenantTransaction,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { isNull, or, sql } from 'drizzle-orm';

import { leadCash } from '../port/lead-cash-sale';
import { GROUP_SPONSOR_PROVIDER } from '../sponsor-coverage/evaluate';
import { effectiveCoverageMembers } from '../sponsor-coverage/resolve';
import {
  getMembershipAccessBucket,
  membershipLifecycleGrantsAccess,
} from '../subscription/lifecycle-reporting';
import {
  judgeSubscription,
  type ActivationFault,
  type PaymentFact,
  type SaleFact,
} from './judge-activation';

export type UnverifiedActivation = Readonly<{
  kind: 'individual' | 'company';
  /** The row that gives access: a subscription, or the roster entry of a company member. */
  source: 'subscription' | 'sponsor_roster_entry';
  sourceId: string;
  fault: ActivationFault;
}>;

export type ActivationReport = Readonly<{
  active: number;
  unverified: readonly UnverifiedActivation[];
  /**
   * Imported members hold `membership_periods`. They give no access yet and the runtime may not
   * read them, so this report never counts them as fine.
   */
  imported: 'not_readable';
}>;

async function readPayments(tx: TenantTransaction, tenantId: string, memberIds: string[]) {
  const payments = new Map<string, PaymentFact[]>();
  if (memberIds.length === 0) return payments;
  const rows = await tx
    .select({
      memberId: memberLeads.convertedUserId,
      saleId: leadPaymentAttempts.saleId,
      method: leadPaymentAttempts.method,
      amountMinor: leadPaymentAttempts.amount,
      currency: leadPaymentAttempts.currency,
      providerTransactionId: leadPaymentAttempts.paddleTransactionId,
      recorderId: auditLog.actorId,
      verifierId: leadPaymentAttempts.verifiedBy,
      verifiedAt: leadPaymentAttempts.verifiedAt,
      createdAt: leadPaymentAttempts.createdAt,
    })
    .from(memberLeads)
    .innerJoin(
      leadPaymentAttempts,
      and(
        eq(leadPaymentAttempts.tenantId, memberLeads.tenantId),
        eq(leadPaymentAttempts.leadId, memberLeads.id),
        eq(leadPaymentAttempts.status, 'succeeded')
      )
    )
    // The maker record that `startPayment` of domain-leads writes with every cash attempt.
    .leftJoin(
      auditLog,
      and(
        eq(auditLog.tenantId, leadPaymentAttempts.tenantId),
        eq(auditLog.id, sql`'lead.cash_attempt_created:' || ${leadPaymentAttempts.id}`)
      )
    )
    .where(and(eq(memberLeads.tenantId, tenantId), inArray(memberLeads.convertedUserId, memberIds)))
    .orderBy(leadPaymentAttempts.createdAt, leadPaymentAttempts.id);
  for (const { memberId, verifiedAt, createdAt, ...fact } of rows) {
    if (!memberId) continue;
    const facts = payments.get(memberId) ?? [];
    facts.push({ ...fact, settledAt: verifiedAt ?? createdAt });
    payments.set(memberId, facts);
  }
  return payments;
}

async function readSales(tx: TenantTransaction, tenantId: string, memberIds: string[]) {
  const sales = new Map<string, SaleFact[]>();
  if (memberIds.length === 0) return sales;
  const rows = await tx
    .select({
      memberId: membershipSales.memberUserId,
      convertedId: memberLeads.convertedUserId,
      sale: {
        id: membershipSales.id,
        kind: membershipSales.kind,
        channel: membershipSales.channel,
        governingLaw: membershipSales.governingLaw,
        priceMinor: membershipSales.priceMinor,
        listPriceMinor: membershipSales.listPriceMinor,
        priceCurrency: membershipSales.priceCurrency,
        amountMkdMinor: membershipSales.amountMkdMinor,
        rateQuote: membershipSales.rateQuote,
        soldAt: membershipSales.soldAt,
      },
    })
    .from(membershipSales)
    .leftJoin(
      memberLeads,
      and(
        eq(memberLeads.tenantId, membershipSales.tenantId),
        eq(memberLeads.id, membershipSales.leadId)
      )
    )
    .where(
      and(
        eq(membershipSales.tenantId, tenantId),
        isNull(membershipSales.voidedAt),
        or(
          inArray(membershipSales.memberUserId, memberIds),
          inArray(memberLeads.convertedUserId, memberIds)
        )
      )
    );
  for (const { memberId, convertedId, sale } of rows) {
    const buyerId = memberId ?? convertedId;
    if (!buyerId) continue;
    const facts = sales.get(buyerId) ?? [];
    facts.push({
      id: sale.id,
      priceMinor: sale.priceMinor,
      currency: sale.priceCurrency,
      cash: sale.kind === 'individual' && sale.channel === 'cash' ? leadCash(sale) : null,
      soldAt: new Date(sale.soldAt),
    });
    sales.set(buyerId, facts);
  }
  return sales;
}

/**
 * Suspension trigger (c) of DIRECTION 6.4: every membership of one tenant that gives access now and
 * has no verified payment of its sale's amount. Reads only. "Active" is the coverage set that access itself uses.
 */
export async function readUnverifiedActivations(
  authority: TenantAuthority,
  now: Date
): Promise<ActivationReport> {
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, async tx => {
    // The coverage set also holds a subscription row that no longer gives access.
    const members = (await effectiveCoverageMembers(tx, tenantId, now)).filter(
      ({ membership }) =>
        membership.source !== 'subscription' ||
        membershipLifecycleGrantsAccess(
          getMembershipAccessBucket({ subscription: membership.subscription, now })
        )
    );
    const buyers = members.filter(m => m.membership.source === 'subscription').map(m => m.userId);
    const payments = await readPayments(tx, tenantId, buyers);
    const sales = await readSales(tx, tenantId, buyers);
    const unverified = members.flatMap(({ userId, membership }): UnverifiedActivation[] => {
      // No table stores a verified company payment, and an approved term is not a payment.
      const company = { kind: 'company', fault: 'company_payment_not_stored' } as const;
      if (membership.source === 'sponsor') {
        return [{ ...company, source: 'sponsor_roster_entry', sourceId: membership.entryId }];
      }
      if (membership.source === 'period') return [];
      const { subscription } = membership;
      const row = { source: 'subscription', sourceId: subscription.id } as const;
      if (subscription.provider === GROUP_SPONSOR_PROVIDER) return [{ ...company, ...row }];
      const fault = judgeSubscription(
        subscription,
        payments.get(userId) ?? [],
        sales.get(userId) ?? []
      );
      return fault ? [{ kind: 'individual', fault, ...row }] : [];
    });
    return { active: members.length, unverified, imported: 'not_readable' };
  });
}
