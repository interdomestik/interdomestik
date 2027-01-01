import { createHash } from 'node:crypto';
import type { TenantTransaction } from '@interdomestik/database';
import { SalesClosedError } from '@interdomestik/database/pilot-switch';
import {
  auditLog,
  leadPaymentAttempts as attempts,
  memberLeads as leads,
  user,
} from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  enqueuePaymentNotice,
  type PaymentCopy,
} from '@interdomestik/domain-communications/payment-notice';
import { lockLeadCashSaleInTx } from '@interdomestik/domain-membership-billing/payment-port-compose';
import { and, eq, exists, inArray, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import {
  CashDecisionError,
  conflict,
  decisionState,
  states,
  validateDecision,
  type Decision,
} from './cash-decision-state';
import { assertLeadSalesOpen } from './sales-admission';
import { cashOperator, requireCashOperatorAccess } from './cash-operator';
import {
  cashMailIdentity,
  readCashMailOutcome,
  reserveCashMail,
  readAgent,
} from './cash-decision-mail';

export { CashMailLocaleError, readPaymentMailbox } from './cash-decision-mail';
export * from './cash-mail-dispatch';

export { CashDecisionError };

export function cashVersion() {
  return sql<string>`to_char(${attempts.updatedAt}, 'YYYY-MM-DD HH24:MI:SS.US')`;
}
type Agent = { branchId: string; agentId: string; leadId: string };

function intentId(namespace: 'receipt' | 'inbox', tenant: string, id: string, key: string) {
  return createHash('sha256')
    .update(JSON.stringify(['cash/v1', namespace, tenant, id, key]))
    .digest('hex');
}

async function lockCashRows(tx: TenantTransaction, tenantId: string, attemptId: string) {
  const [row] = await tx
    .select({ attempt: attempts, versionToken: cashVersion() })
    .from(attempts)
    .where(
      and(eq(attempts.id, attemptId), eq(attempts.tenantId, tenantId), eq(attempts.method, 'cash'))
    )
    .for('no key update');
  if (!row) throw new CashDecisionError('NOT_FOUND');
  const [binding] = await tx
    .select({ lead: leads })
    .from(leads)
    .where(
      and(
        eq(leads.tenantId, tenantId),
        eq(leads.id, row.attempt.leadId),
        exists(
          tx
            .select({ id: user.id })
            .from(user)
            .where(and(eq(user.id, leads.agentId), eq(user.tenantId, tenantId)))
        )
      )
    )
    .for('no key update');
  if (!binding) throw new CashDecisionError('NOT_FOUND');
  return { ...row, lead: binding.lead };
}

async function salesAdmission(tx: TenantTransaction, tenantId: string, attemptId: string) {
  const [snapshot] = await tx
    .select({ attempt: { status: attempts.status } })
    .from(attempts)
    .where(
      and(eq(attempts.id, attemptId), eq(attempts.tenantId, tenantId), eq(attempts.method, 'cash'))
    )
    .limit(1);
  if (!snapshot || !['pending', 'needs_info'].includes(snapshot.attempt.status)) return 'skipped';
  try {
    await assertLeadSalesOpen(tx, tenantId);
    return 'open';
  } catch (error) {
    if (!(error instanceof SalesClosedError)) throw error;
    return 'closed';
  }
}

async function requireAgent(tx: TenantTransaction, tenantId: string, target: Agent) {
  if (!target.branchId || !(await readAgent(tx, tenantId, target))) conflict();
}

async function matchingReceipt(
  tx: TenantTransaction,
  id: string,
  tenantId: string,
  actorId: string,
  input: Decision
) {
  const [prior] = await tx
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.tenantId, tenantId), eq(auditLog.id, id)));
  if (!prior) return false;
  if (
    prior.actorId !== actorId ||
    prior.entityId !== input.attemptId ||
    prior.entityType !== 'payment_attempt' ||
    prior.action !== 'VERIFY_PAYMENT_NEEDS_INFO' ||
    prior.metadata.note !== input.note ||
    prior.metadata.observedVersion !== input.observedVersion ||
    prior.metadata.newStatus !== 'needs_info'
  )
    conflict();
  return true;
}

async function markLeadPaid(tx: TenantTransaction, tenantId: string, leadId: string) {
  const paid = await tx
    .update(leads)
    .set({ status: 'paid', updatedAt: new Date() })
    .where(
      and(
        eq(leads.tenantId, tenantId),
        eq(leads.id, leadId),
        inArray(leads.status, ['new', 'payment_pending'])
      )
    )
    .returning({ id: leads.id });
  if (paid.length !== 1) conflict();
}

async function reserveMail(
  tx: TenantTransaction,
  authority: TenantAuthority,
  identity: ReturnType<typeof cashMailIdentity> | undefined,
  target: Parameters<typeof reserveCashMail>[3]
) {
  return identity ? await reserveCashMail(tx, authority, identity, target) : undefined;
}

/** Without its sale a payment is never approved, nor confirmed as approved. */
function requireLinkedSale(decision: Decision['decision'], saleId: string | null) {
  if (decision === 'approve' && saleId === null) conflict();
}

function rejectionOf(
  decision: Decision['decision'],
  lead: { agentId: string; firstName: string; lastName: string },
  { amount, currency }: { amount: number; currency: string }
) {
  if (decision !== 'reject') return undefined;
  return {
    agentId: lead.agentId,
    leadName: `${lead.firstName} ${lead.lastName}`,
    amount,
    currency,
  };
}

export async function decideCash(
  authority: TenantAuthority,
  input: Decision,
  copy: PaymentCopy,
  mailEnabled = true
) {
  const operator = cashOperator(authority);
  const { tenantId, actor } = operator;
  const { attemptId, decision, observedVersion, note, key } = input;
  validateDecision(input);
  return withTenantAuthority(authority, async tx => {
    const sales =
      decision === 'approve' ? await salesAdmission(tx, tenantId, attemptId) : 'skipped';
    const { attempt, lead, versionToken } = await lockCashRows(tx, tenantId, attemptId);
    requireCashOperatorAccess(operator, lead);
    const receiptKey = key ?? (decision === 'reject' ? observedVersion : undefined);
    const id = receiptKey ? intentId('receipt', tenantId, attemptId, receiptKey) : nanoid();
    const mailIdentity = cashMailIdentity(tenantId, id, decision);
    const current = {
      status: attempt.status,
      observedVersion: versionToken,
      isResubmission: attempt.isResubmission,
    };
    const outcome = {
      success: true,
      decision,
      leadId: lead.id,
      email: undefined,
      rejection: undefined,
      mailOutcome: undefined,
    };
    if (key && (await matchingReceipt(tx, id, tenantId, actor.userId, input))) {
      const mailOutcome = await readCashMailOutcome(tx, mailIdentity);
      return {
        ...outcome,
        ...current,
        replay: true,
        recordedStatus: 'needs_info' as const,
        mailOutcome,
      };
    }
    requireLinkedSale(decision, attempt.saleId);
    const settled = decisionState(input, attempt.status, versionToken, sales);
    if (settled) {
      const mailOutcome = await readCashMailOutcome(tx, mailIdentity);
      return { ...outcome, ...current, ...settled, mailOutcome };
    }
    if (decision === 'approve' && !(await lockLeadCashSaleInTx(tx, tenantId, attempt))) conflict();
    const target = { leadId: lead.id, agentId: lead.agentId, branchId: lead.branchId };
    if (key) await requireAgent(tx, tenantId, target);
    const status = states[decision];
    const [changed] = await tx
      .update(attempts)
      .set({
        status,
        isResubmission: false,
        verifiedBy: actor.userId,
        verifiedAt: new Date(),
        updatedAt: sql`greatest(clock_timestamp(), ${attempts.updatedAt} + interval '1 microsecond')`,
        verificationNote: note || null,
      })
      .where(
        and(
          eq(attempts.id, attemptId),
          eq(attempts.tenantId, tenantId),
          eq(attempts.method, 'cash'),
          eq(attempts.status, attempt.status),
          eq(cashVersion(), observedVersion)
        )
      )
      .returning({ id: attempts.id, observedVersion: cashVersion() });
    if (!changed) conflict();

    const [receipt] = await tx
      .insert(auditLog)
      .values({
        id,
        tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: `VERIFY_PAYMENT_${decision.toUpperCase()}`,
        entityType: 'payment_attempt',
        entityId: attemptId,
        metadata: {
          amount: attempt.amount,
          currency: attempt.currency,
          leadId: lead.id,
          previousStatus: attempt.status,
          newStatus: status,
          note,
          observedVersion,
          committedVersion: changed.observedVersion,
        },
      })
      .returning({ id: auditLog.id });
    if (receipt?.id !== id) conflict();
    const email = await reserveMail(tx, authority, mailEnabled ? mailIdentity : undefined, target);

    if (key) {
      const noticeId = intentId('inbox', tenantId, attemptId, key);
      await enqueuePaymentNotice(tx, { id: noticeId, tenantId, userId: lead.agentId }, copy);
    }
    if (decision === 'approve') await markLeadPaid(tx, tenantId, lead.id);
    return {
      ...outcome,
      status,
      observedVersion: changed.observedVersion,
      isResubmission: false,
      replay: false,
      email,
      rejection: rejectionOf(decision, lead, attempt),
    };
  });
}
