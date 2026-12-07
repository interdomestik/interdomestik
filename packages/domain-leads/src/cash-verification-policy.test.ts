import { describe, expect, it } from 'vitest';

import {
  decideCashVerification,
  type CashDecisionEvidence,
  type CashDecisionReceipt,
} from './cash-verification-policy';

const version = '2026-12-06 12:00:00.123456';
const resultVersion = '2026-12-06 12:00:00.123457';
const approve = { attemptId: 'cash-attempt', version, decision: 'approve' };
const reject = { ...approve, decision: 'reject', reasonCode: 'synthetic_mismatch' };

const maker = {
  id: 'lead.cash_attempt_created:cash-attempt',
  tenantId: 'tenant-a',
  attemptId: 'cash-attempt',
  actorId: 'original-maker',
  actorRole: 'agent',
  action: 'lead.cash_attempt_created',
  entityType: 'payment_attempt',
};

const checker = {
  actorId: 'checker',
  tenantId: 'tenant-a',
  purpose: 'session',
  role: 'finance_verifier',
  active: true,
  hasOperationalRole: false,
};

const attempt = {
  tenantId: 'tenant-a',
  attemptId: 'cash-attempt',
  method: 'cash',
  status: 'pending',
  version,
  isResubmission: false,
};

const evidence = {
  checker,
  attempt,
  maker,
  receipt: null,
  salesOpen: true,
  rejectReasonCodes: ['synthetic_mismatch'],
} satisfies CashDecisionEvidence;

const receipt = {
  tenantId: 'tenant-a',
  attemptId: 'cash-attempt',
  checkerId: 'checker',
  priorVersion: version,
  committedVersion: resultVersion,
  decision: 'approve',
  reasonCode: null,
} satisfies CashDecisionReceipt;

describe('dormant cash checker policy', () => {
  it('binds the compare-and-set and the decision audit to the same tenant, checker and version', () => {
    expect(decideCashVerification(approve, evidence)).toEqual({
      kind: 'apply',
      match: {
        tenantId: 'tenant-a',
        attemptId: 'cash-attempt',
        version,
        status: 'pending',
        isResubmission: false,
      },
      nextStatus: 'succeeded',
      audit: {
        tenantId: 'tenant-a',
        attemptId: 'cash-attempt',
        checkerId: 'checker',
        priorVersion: version,
        decision: 'approve',
        reasonCode: null,
      },
    });
  });

  it.each([
    { checker: null },
    { checker: { ...checker, actorId: maker.actorId } },
    { checker: { ...checker, actorId: '' } },
    { checker: { ...checker, active: false } },
    { checker: { ...checker, purpose: 'trusted_job' } },
    { checker: { ...checker, role: 'tenant_admin' } },
    { checker: { ...checker, role: 'legal' } },
    { checker: { ...checker, hasOperationalRole: true } },
    { checker: { ...checker, tenantId: 'tenant-b' } },
    { attempt: null },
    { attempt: { ...attempt, tenantId: 'tenant-b' } },
    { attempt: { ...attempt, attemptId: 'different-attempt' } },
    { attempt: { ...attempt, method: 'card' } },
    { attempt: { ...attempt, status: 'needs_info' } },
    { attempt: { ...attempt, isResubmission: true } },
    { attempt: { ...attempt, version: resultVersion } },
    { maker: null },
    { maker: { ...maker, tenantId: 'tenant-b' } },
    { maker: { ...maker, actorId: '' } },
    { maker: { ...maker, actorRole: 'finance_verifier' } },
    { maker: { ...maker, action: 'PAYMENT_RESUBMITTED' } },
    { maker: { ...maker, entityType: 'member_lead' } },
    { maker: { ...maker, id: 'another-proof' } },
    { maker: { ...maker, attemptId: 'another-attempt' } },
  ])('refuses unbound or ineligible evidence %#', override => {
    expect(decideCashVerification(approve, { ...evidence, ...override })).toEqual({
      kind: 'denied',
    });
  });

  it.each([
    { ...approve, actorId: 'original-maker' },
    { ...approve, tenantId: 'tenant-b' },
    { ...approve, notes: 'free text' },
    { ...approve, decision: 'needs_info' },
    { ...approve, version: '' },
    { ...reject, reasonCode: 'unknown_code' },
    { ...reject, reasonCode: undefined },
  ])('refuses invalid or excessive request fields %#', request => {
    expect(decideCashVerification(request, evidence)).toEqual({ kind: 'denied' });
  });

  it('requires open sales for a new approval while a listed rejection can settle the attempt', () => {
    expect(decideCashVerification(approve, { ...evidence, salesOpen: false })).toEqual({
      kind: 'denied',
    });
    expect(decideCashVerification(reject, { ...evidence, salesOpen: false })).toMatchObject({
      kind: 'apply',
      nextStatus: 'rejected',
      audit: { decision: 'reject', reasonCode: 'synthetic_mismatch' },
    });
  });

  it('returns an exact prior decision after rechecking authority even after sales close', () => {
    const committed = {
      ...evidence,
      attempt: { ...attempt, status: 'succeeded', version: resultVersion },
      receipt,
      salesOpen: false,
    };

    expect(decideCashVerification(approve, committed)).toEqual({ kind: 'replay' });
    expect(decideCashVerification(approve, { ...committed, receipt: null })).toEqual({
      kind: 'denied',
    });
    expect(decideCashVerification(approve, { ...committed, maker: null })).toEqual({
      kind: 'denied',
    });
    expect(
      decideCashVerification(approve, { ...committed, checker: { ...checker, active: false } })
    ).toEqual({ kind: 'denied' });
    expect(
      decideCashVerification(approve, { ...committed, checker: { ...checker, actorId: 'other' } })
    ).toEqual({ kind: 'denied' });
    expect(decideCashVerification({ ...approve, version: resultVersion }, committed)).toEqual({
      kind: 'denied',
    });
    expect(decideCashVerification(reject, committed)).toEqual({ kind: 'denied' });
    expect(
      decideCashVerification(approve, {
        ...committed,
        receipt: { ...receipt, committedVersion: 'closure-overwritten' },
      })
    ).toEqual({ kind: 'denied' });
  });

  it('requires the same stored rejection reason on replay', () => {
    const committed = {
      ...evidence,
      attempt: { ...attempt, status: 'rejected', version: resultVersion },
      rejectReasonCodes: ['synthetic_mismatch', 'synthetic_duplicate'],
      receipt: { ...receipt, decision: 'reject', reasonCode: 'synthetic_mismatch' },
    } satisfies CashDecisionEvidence;

    expect(decideCashVerification(reject, committed)).toEqual({ kind: 'replay' });
    expect(
      decideCashVerification({ ...reject, reasonCode: 'synthetic_duplicate' }, committed)
    ).toEqual({ kind: 'denied' });
  });
});
