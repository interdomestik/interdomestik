import { createHash } from 'node:crypto';
import type { TenantTransaction } from '@interdomestik/database';
import { SalesClosedError } from '@interdomestik/database/pilot-switch';
import { auditLog, user } from '@interdomestik/database/schema';
import {
  leadPaymentAttempts as attempts,
  memberLeads as leads,
} from '@interdomestik/database/schema/leads';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  enqueuePaymentNotice,
  paymentMail,
} from '@interdomestik/domain-communications/payment-notice';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
import { and, eq, exists, inArray, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { assertLeadSalesOpen } from './sales-admission';

export function cashVersion() {
  return sql<string>`to_char(${attempts.updatedAt}, 'YYYY-MM-DD HH24:MI:SS.US')`;
}
const states = { approve: 'succeeded', reject: 'rejected', needs_info: 'needs_info' } as const;
type Decision = {
  attemptId: string;
  decision: keyof typeof states;
  observedVersion: string;
  note?: string;
  key?: string;
};
type Agent = { branchId: string; agentId: string; leadId: string };

export class CashDecisionError extends Error {
  constructor(readonly code: 'CONFLICT' | 'NOT_FOUND' | 'FORBIDDEN' | 'VALIDATION_ERROR') {
    super(code === 'NOT_FOUND' ? 'Payment attempt not found.' : code);
  }
}

function conflict(): never {
  throw new CashDecisionError('CONFLICT');
}

function intentId(namespace: 'receipt' | 'inbox', tenant: string, id: string, key: string) {
  return createHash('sha256')
    .update(JSON.stringify(['cash/v1', namespace, tenant, id, key]))
    .digest('hex');
}

function operator(authority: TenantAuthority) {
  const { purpose, principal, tenantId, accessTenantId } = readTenantAuthority(authority);
  if (
    purpose !== 'session' ||
    tenantId !== accessTenantId ||
    !principal ||
    !isStaffOrHigher(principal.role)
  )
    throw new CashDecisionError('FORBIDDEN');
  const scoped = principal.role === 'staff' || principal.role === 'branch_manager';
  if (scoped && !principal.branchId) throw new CashDecisionError('NOT_FOUND');
  return { tenantId, actor: principal, branch: scoped ? principal.branchId : null };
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
    .select({ attempt: attempts, versionToken: cashVersion() })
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

async function readAgent(tx: TenantTransaction, tenantId: string, target: Agent) {
  const [agent] = await tx
    .select({ email: user.email, verified: user.emailVerified })
    .from(user)
    .where(
      and(
        eq(user.tenantId, tenantId),
        eq(user.id, target.agentId),
        eq(user.branchId, target.branchId),
        eq(user.role, 'agent'),
        eq(user.tenantClassificationPending, false)
      )
    )
    .for('share');
  return agent;
}

export async function readPaymentMailbox(authority: TenantAuthority, target: Agent) {
  const { tenantId } = operator(authority);
  return withTenantAuthority(authority, async tx => {
    const [assigned] = await tx
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(
          eq(leads.tenantId, tenantId),
          eq(leads.id, target.leadId),
          eq(leads.agentId, target.agentId),
          eq(leads.branchId, target.branchId)
        )
      )
      .for('share');
    if (!assigned) return null;
    const agent = await readAgent(tx, tenantId, target);
    if (!agent?.verified) return null;
    return { email: agent.email, template: await paymentMail(tx, tenantId, target.agentId) };
  });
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

export async function decideCash(authority: TenantAuthority, input: Decision) {
  const { tenantId, actor } = operator(authority);
  const { attemptId, decision, observedVersion, note, key } = input;
  if (
    (decision !== 'approve' && !note?.trim()) ||
    (decision === 'needs_info' ? !key : key !== undefined)
  )
    throw new CashDecisionError('VALIDATION_ERROR');
  return withTenantAuthority(authority, async tx => {
    const sales =
      decision === 'approve' ? await salesAdmission(tx, tenantId, attemptId) : 'skipped';
    const { attempt, lead, versionToken } = await lockCashRows(tx, tenantId, attemptId);
    const { branch } = operator(authority);
    if (branch && lead.branchId !== branch) throw new CashDecisionError('NOT_FOUND');
    if (lead.agentId === actor.userId) throw new CashDecisionError('FORBIDDEN');
    const id = key ? intentId('receipt', tenantId, attemptId, key) : nanoid();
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
    };
    if (key && (await matchingReceipt(tx, id, tenantId, actor.userId, input)))
      return { ...outcome, ...current, replay: true, recordedStatus: 'needs_info' as const };
    if (attempt.status !== 'pending' && attempt.status !== 'needs_info') {
      if (decision === 'approve' && attempt.status === 'succeeded')
        return { ...outcome, ...current, message: 'Already approved' };
      if (decision === 'reject' && attempt.status === 'rejected')
        return { ...outcome, ...current, message: 'Already rejected', leadId: null };
      conflict();
    }
    if (observedVersion !== versionToken) conflict();
    if (decision === 'approve') {
      if (sales === 'skipped') conflict();
      if (sales === 'closed') throw new SalesClosedError();
    }
    const target = { leadId: lead.id, agentId: lead.agentId, branchId: lead.branchId };
    if (key && (!target.branchId || !(await readAgent(tx, tenantId, target)))) conflict();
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

    if (key) {
      const noticeId = intentId('inbox', tenantId, attemptId, key);
      if (
        (await enqueuePaymentNotice(tx, { id: noticeId, tenantId, userId: lead.agentId })) !==
        noticeId
      )
        conflict();
    }
    if (decision === 'approve') {
      const paid = await tx
        .update(leads)
        .set({ status: 'paid', updatedAt: new Date() })
        .where(
          and(
            eq(leads.tenantId, tenantId),
            eq(leads.id, lead.id),
            inArray(leads.status, ['new', 'payment_pending'])
          )
        )
        .returning({ id: leads.id });
      if (paid.length !== 1) conflict();
    }
    return {
      ...outcome,
      status,
      observedVersion: changed.observedVersion,
      isResubmission: false,
      replay: false,
      email: key ? target : undefined,
      rejection:
        decision === 'reject'
          ? {
              agentId: lead.agentId,
              leadName: `${lead.firstName} ${lead.lastName}`,
              amount: attempt.amount,
              currency: attempt.currency,
            }
          : undefined,
    };
  });
}
