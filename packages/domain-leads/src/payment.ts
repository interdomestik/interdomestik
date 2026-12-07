import { auditLog, leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { and, eq, notInArray } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { UnauthorizedError } from '@interdomestik/shared-auth/errors';
import { assertLeadSalesOpen } from './sales-admission';
// We might need to import paddle helper if we generate a transaction server-side
// import { getPaddle } from '@interdomestik/domain-membership-billing/paddle-server';

export const startPaymentSchema = z.strictObject({
  leadId: z.string(),
  method: z.enum(['card', 'cash']),
  priceId: z.string(), // The membership price ID (Paddle or internal)
  amountCents: z.number().int().positive(), // For cash references or cross-check
});

export type StartPaymentInput = z.infer<typeof startPaymentSchema>;

type StartPaymentContext =
  | { authority: TenantAuthority }
  | { authority: TenantAuthority; agentId: string; branchId: string };

const CASH_MAKER_EVENT = 'lead.cash_attempt_created';

function requireCashMaker(ctx: StartPaymentContext): string {
  const { principal, purpose } = readTenantAuthority(ctx.authority);
  if (
    purpose !== 'session' ||
    principal?.role !== 'agent' ||
    !('agentId' in ctx) ||
    principal.userId !== ctx.agentId ||
    !ctx.branchId ||
    principal.branchId !== ctx.branchId
  ) {
    throw new UnauthorizedError('Cash payment requires an authorized agent session');
  }
  return principal.userId;
}

function buildLeadPaymentScope(ctx: StartPaymentContext, leadId: string) {
  const { tenantId } = readTenantAuthority(ctx.authority);
  const agentScopeConditions =
    'agentId' in ctx
      ? [eq(memberLeads.agentId, ctx.agentId), eq(memberLeads.branchId, ctx.branchId)]
      : [];
  const conditions = [
    eq(memberLeads.id, leadId),
    eq(memberLeads.tenantId, tenantId),
    ...agentScopeConditions,
  ];

  const scopedWhere = and(...conditions);
  if (!scopedWhere) {
    throw new Error('Lead not found');
  }

  return scopedWhere;
}

async function markLeadPaymentPending(
  ctx: StartPaymentContext,
  input: StartPaymentInput,
  attemptId: string,
  makerId: string | null,
  scopedWhere: NonNullable<ReturnType<typeof buildLeadPaymentScope>>
) {
  const { tenantId } = readTenantAuthority(ctx.authority);
  // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
  await withTenantAuthority(ctx.authority, async tx => {
    await assertLeadSalesOpen(tx, tenantId);
    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    const updatedRows = await tx
      .update(memberLeads)
      .set({ status: 'payment_pending' })
      // A verified ('paid') or converted lead never re-enters payment, even under a race.
      .where(and(scopedWhere, notInArray(memberLeads.status, ['converted', 'paid'])))
      .returning({ id: memberLeads.id });

    if (updatedRows.length === 0) {
      throw new Error('Lead not found');
    }

    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    await tx.insert(leadPaymentAttempts).values({
      id: attemptId,
      tenantId,
      leadId: input.leadId,
      method: input.method,
      status: 'pending',
      amount: input.amountCents,
      currency: 'EUR',
    });

    if (makerId !== null) {
      const evidenceId = `${CASH_MAKER_EVENT}:${attemptId}`;
      const [evidence] = await tx
        .insert(auditLog)
        .values({
          id: evidenceId,
          tenantId,
          actorId: makerId,
          actorRole: 'agent',
          action: CASH_MAKER_EVENT,
          entityType: 'payment_attempt',
          entityId: attemptId,
        })
        .returning({ id: auditLog.id });
      if (evidence?.id !== evidenceId) throw new Error('Cash payment audit was not recorded');
    }
  });
}

export async function startPayment(ctx: StartPaymentContext, input: StartPaymentInput) {
  const { leadId, method } = input;
  const makerId = method === 'cash' ? requireCashMaker(ctx) : null;
  const scopedWhere = buildLeadPaymentScope(ctx, leadId);

  // 1. Validate Lead
  // db-access-guard: tenant-scoped -- reason: tenantId from validated function parameter at current DB boundary
  const lead = await withTenantAuthority(ctx.authority, tx =>
    tx.query.memberLeads.findFirst({
      where: scopedWhere,
    })
  );

  if (!lead) throw new Error('Lead not found');
  if (lead.status === 'converted') throw new Error('Lead already converted');
  if (lead.status === 'paid') throw new Error('Lead payment already verified');

  const attemptId = `pay_attempt_${nanoid()}`;

  await markLeadPaymentPending(ctx, input, attemptId, makerId, scopedWhere);

  return { attemptId, status: 'pending', method };
}
