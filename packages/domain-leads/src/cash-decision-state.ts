import { SalesClosedError } from '@interdomestik/database/pilot-switch';

export const states = {
  approve: 'succeeded',
  reject: 'rejected',
  needs_info: 'needs_info',
} as const;
export type Decision = {
  attemptId: string;
  decision: keyof typeof states;
  observedVersion: string;
  note?: string;
  key?: string;
};

export class CashDecisionError extends Error {
  constructor(readonly code: 'CONFLICT' | 'NOT_FOUND' | 'FORBIDDEN' | 'VALIDATION_ERROR') {
    super(code === 'NOT_FOUND' ? 'Payment attempt not found.' : code);
  }
}

export function conflict(): never {
  throw new CashDecisionError('CONFLICT');
}

export function validateDecision({ decision, note, key }: Decision) {
  if (
    (decision !== 'approve' && !note?.trim()) ||
    (decision === 'needs_info' ? !key : key !== undefined)
  )
    throw new CashDecisionError('VALIDATION_ERROR');
}

export function decisionState(
  { decision, observedVersion }: Decision,
  status: string,
  versionToken: string,
  sales: 'skipped' | 'open' | 'closed'
) {
  if (status !== 'pending' && status !== 'needs_info') {
    if (decision === 'approve' && status === 'succeeded') return { message: 'Already approved' };
    if (decision === 'reject' && status === 'rejected')
      return { message: 'Already rejected', leadId: null };
    conflict();
  }
  if (observedVersion !== versionToken) conflict();
  if (decision === 'approve') {
    if (sales === 'skipped') conflict();
    if (sales === 'closed') throw new SalesClosedError();
  }
  return undefined;
}
