import type { TenantTransaction } from '@interdomestik/database';
import { SalesClosedError } from '@interdomestik/database/pilot-switch';
import { auditLog, leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { recordSaleInputSchema } from '@interdomestik/domain-membership-billing/payment-port';
import {
  leadCash,
  recordOnlySaleInTx,
} from '@interdomestik/domain-membership-billing/payment-port/compose';
import { UnauthorizedError } from '@interdomestik/shared-auth/errors';
import { and, eq, notInArray } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { assertLeadSalesOpen } from './sales-admission';

export const startPaymentSchema = recordSaleInputSchema.omit({ buyer: true }).extend({
  leadId: recordSaleInputSchema.shape.planVersionId,
  channel: z.literal('cash'),
  /** The currency the agent accepted to take; an expectation, never the source of the money. */
  collectionCurrency: z.enum(['EUR', 'MKD']),
});

export type StartPaymentInput = z.infer<typeof startPaymentSchema>;

type StartPaymentContext =
  | { authority: TenantAuthority }
  | { authority: TenantAuthority; agentId: string; branchId: string };

const CASH_MAKER_EVENT = 'lead.cash_attempt_created';

function requireCashMaker(ctx: StartPaymentContext) {
  const { tenantId, accessTenantId, principal, purpose } = readTenantAuthority(ctx.authority);
  if (
    purpose !== 'session' ||
    accessTenantId !== tenantId ||
    principal?.role !== 'agent' ||
    !('agentId' in ctx) ||
    principal.userId !== ctx.agentId ||
    !ctx.branchId ||
    principal.branchId !== ctx.branchId
  ) {
    throw new UnauthorizedError('Cash payment requires an authorized agent session');
  }
  return { id: principal.userId, tenantId, branchId: ctx.branchId };
}

type AttemptMoney = NonNullable<ReturnType<typeof leadCash>>;
const LARGEST_ATTEMPT = 2_147_483_647n;

/** Thrown inside the transaction, so that a sale and charge just made go back with it. */
class CashRefusal extends Error {
  constructor(readonly code: 'stale_offer' | 'conflict') {
    super(code);
  }
}

type CashMaker = ReturnType<typeof requireCashMaker>;

function paymentStarted(attemptId: string, status: typeof leadPaymentAttempts.$inferSelect.status) {
  return { ok: true, attemptId, status, method: 'cash' } as const;
}

async function writeLinkedAttempt(
  tx: TenantTransaction,
  maker: CashMaker,
  leadId: string,
  saleId: string,
  cash: AttemptMoney
) {
  const { tenantId } = maker;
  if (cash.minor > LARGEST_ATTEMPT) throw new RangeError('Sale amount exceeds attempt range');
  await assertLeadSalesOpen(tx, tenantId);
  const scope = withTenant(
    tenantId,
    memberLeads.tenantId,
    and(
      eq(memberLeads.id, leadId),
      eq(memberLeads.agentId, maker.id),
      eq(memberLeads.branchId, maker.branchId)
    )
  );
  const lead = await tx.query.memberLeads.findFirst({ where: scope, columns: { status: true } });
  if (!lead) throw new Error('Lead not found');
  if (lead.status === 'converted') throw new Error('Lead already converted');
  if (lead.status === 'paid') throw new Error('Lead payment already verified');

  const [updated] = await tx
    .update(memberLeads)
    .set({ status: 'payment_pending' })
    .where(and(scope, notInArray(memberLeads.status, ['converted', 'paid'])))
    .returning({ id: memberLeads.id });

  // Throw so a sale made in this transaction rolls back with the refused transition.
  if (!updated) throw new Error('Lead not found');

  const attemptId = `pay_attempt_${nanoid()}`;
  await tx.insert(leadPaymentAttempts).values({
    id: attemptId,
    tenantId,
    leadId,
    saleId,
    method: 'cash',
    status: 'pending',
    amount: Number(cash.minor),
    currency: cash.currency,
  });

  const evidenceId = `${CASH_MAKER_EVENT}:${attemptId}`;
  const [evidence] = await tx
    .insert(auditLog)
    .values({
      id: evidenceId,
      tenantId,
      actorId: maker.id,
      actorRole: 'agent',
      action: CASH_MAKER_EVENT,
      entityType: 'payment_attempt',
      entityId: attemptId,
    })
    .returning({ id: auditLog.id });
  if (evidence?.id !== evidenceId) throw new Error('Cash payment audit was not recorded');

  return paymentStarted(attemptId, 'pending');
}

export async function startPayment(ctx: StartPaymentContext, raw: unknown) {
  const { leadId, collectionCurrency, ...offer } = startPaymentSchema.parse(raw);
  const maker = requireCashMaker(ctx);
  return withTenantAuthority(ctx.authority, async tx => {
    const result = await recordOnlySaleInTx(
      tx,
      ctx.authority,
      { ...offer, buyer: { leadId } },
      maker
    );
    if (!result.ok && result.code === 'CLOSED') throw new SalesClosedError();
    if (!result.ok) return result;

    const cash = leadCash(result.sale);
    const accepted = cash?.currency === collectionCurrency ? cash : null;
    const [attempt] = await tx
      .select({
        id: leadPaymentAttempts.id,
        status: leadPaymentAttempts.status,
        amount: leadPaymentAttempts.amount,
        currency: leadPaymentAttempts.currency,
      })
      .from(leadPaymentAttempts)
      .where(
        withTenant(
          maker.tenantId,
          leadPaymentAttempts.tenantId,
          and(
            eq(leadPaymentAttempts.saleId, result.sale.id),
            eq(leadPaymentAttempts.leadId, leadId)
          )
        )
      );
    if (!attempt) {
      if (!accepted) throw new CashRefusal('stale_offer');
      return writeLinkedAttempt(tx, maker, leadId, result.sale.id, accepted);
    }
    if (accepted?.minor !== BigInt(attempt.amount) || accepted.currency !== attempt.currency) {
      throw new CashRefusal('conflict');
    }
    return paymentStarted(attempt.id, attempt.status);
  }).catch((error: unknown) => {
    if (!(error instanceof CashRefusal)) throw error;
    return { ok: false, code: error.code } as const;
  });
}
