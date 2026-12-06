import { z } from 'zod';

export type CashVerifierRole = 'finance_verifier';

export type CashVerificationItem = Readonly<{
  attemptId: string;
  amount: number;
  currency: string;
  createdAt: string;
  status: 'pending';
  version: string;
}>;

const identifier = z
  .string()
  .min(1)
  .refine(value => value.trim() === value);
const requestFields = { attemptId: identifier, version: identifier };
const cashDecisionRequest = z.discriminatedUnion('decision', [
  z.strictObject({ ...requestFields, decision: z.literal('approve') }),
  z.strictObject({ ...requestFields, decision: z.literal('reject'), reasonCode: identifier }),
]);

type CashDecisionRequest = z.infer<typeof cashDecisionRequest>;
type CashDecisionStatus = 'succeeded' | 'rejected';

const statuses = {
  approve: 'succeeded',
  reject: 'rejected',
} as const satisfies Record<CashDecisionRequest['decision'], CashDecisionStatus>;

type CashDecisionAudit = Readonly<{
  tenantId: string;
  attemptId: string;
  checkerId: string;
  priorVersion: string;
}> &
  (
    | Readonly<{ decision: 'approve'; reasonCode: null }>
    | Readonly<{ decision: 'reject'; reasonCode: string }>
  );

export type CashDecisionReceipt = CashDecisionAudit & Readonly<{ committedVersion: string }>;

export type CashDecisionEvidence = Readonly<{
  checker: Readonly<{
    actorId: string;
    tenantId: string;
    purpose: string;
    role: string | null;
    active: boolean;
    hasOperationalRole: boolean;
  }> | null;
  attempt: Readonly<{
    tenantId: string;
    attemptId: string;
    method: string;
    status: string;
    version: string;
    isResubmission: boolean;
  }> | null;
  maker: Readonly<{
    id: string;
    tenantId: string;
    attemptId: string;
    actorId: string | null;
    actorRole: string | null;
    action: string;
    entityType: string;
  }> | null;
  receipt: CashDecisionReceipt | null;
  salesOpen: boolean;
  rejectReasonCodes: readonly string[];
}>;

type CashDecision =
  | Readonly<{ kind: 'denied' | 'replay' }>
  | Readonly<{
      kind: 'apply';
      match: Readonly<{
        tenantId: string;
        attemptId: string;
        version: string;
        status: 'pending';
        isResubmission: false;
      }>;
      nextStatus: CashDecisionStatus;
      audit: CashDecisionAudit;
    }>;

const denied = { kind: 'denied' } as const;
const financeVerifierRole: CashVerifierRole = 'finance_verifier';

function matchesReceipt(stored: CashDecisionReceipt, planned: CashDecisionAudit): boolean {
  return (
    stored.tenantId === planned.tenantId &&
    stored.attemptId === planned.attemptId &&
    stored.checkerId === planned.checkerId &&
    stored.priorVersion === planned.priorVersion &&
    stored.decision === planned.decision &&
    stored.reasonCode === planned.reasonCode
  );
}

/** Plans a decision from evidence read by a trusted adapter inside the same tenant transaction. */
export function decideCashVerification(raw: unknown, evidence: CashDecisionEvidence): CashDecision {
  const parsed = cashDecisionRequest.safeParse(raw);
  if (!parsed.success) return denied;

  const request = parsed.data;
  const { checker, attempt, maker, receipt, salesOpen, rejectReasonCodes } = evidence;
  if (
    !checker ||
    checker.purpose !== 'session' ||
    checker.role !== financeVerifierRole ||
    checker.active !== true ||
    checker.hasOperationalRole !== false ||
    !checker.actorId.trim() ||
    !checker.tenantId.trim()
  ) {
    return denied;
  }
  if (
    !attempt ||
    attempt.tenantId !== checker.tenantId ||
    attempt.attemptId !== request.attemptId ||
    attempt.method !== 'cash' ||
    attempt.isResubmission !== false
  ) {
    return denied;
  }
  if (
    !maker?.actorId?.trim() ||
    maker.actorId === checker.actorId ||
    maker.tenantId !== attempt.tenantId ||
    maker.attemptId !== attempt.attemptId ||
    maker.id !== `lead.cash_attempt_created:${attempt.attemptId}` ||
    maker.action !== 'lead.cash_attempt_created' ||
    maker.entityType !== 'payment_attempt' ||
    maker.actorRole !== 'agent'
  ) {
    return denied;
  }

  const auditIdentity = {
    tenantId: checker.tenantId,
    attemptId: attempt.attemptId,
    checkerId: checker.actorId,
    priorVersion: request.version,
  };
  const audit: CashDecisionAudit =
    request.decision === 'approve'
      ? { ...auditIdentity, decision: 'approve', reasonCode: null }
      : { ...auditIdentity, decision: 'reject', reasonCode: request.reasonCode };
  const nextStatus = statuses[request.decision];

  if (receipt) {
    return attempt.status === nextStatus &&
      attempt.version === receipt.committedVersion &&
      receipt.committedVersion !== receipt.priorVersion &&
      matchesReceipt(receipt, audit)
      ? { kind: 'replay' }
      : denied;
  }
  if (attempt.status !== 'pending' || attempt.version !== request.version) return denied;
  if (
    request.decision === 'approve'
      ? salesOpen !== true
      : !rejectReasonCodes.includes(request.reasonCode)
  ) {
    return denied;
  }

  return {
    kind: 'apply',
    match: {
      tenantId: attempt.tenantId,
      attemptId: attempt.attemptId,
      version: request.version,
      status: 'pending',
      isResubmission: false,
    },
    nextStatus,
    audit,
  };
}
