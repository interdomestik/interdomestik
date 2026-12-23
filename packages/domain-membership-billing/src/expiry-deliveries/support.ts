import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

import type { ExpiryDeliveryKey, ExpiryDeliveryRecord, ExpiryDeliveryState } from './types';

export const LEASE_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 8;
export const INITIAL_BACKOFF_MS = 15 * 60_000;
export const MAX_BACKOFF_MS = 86_400_000;

export function refusal<Code extends string>(code: Code) {
  return { ok: false, code } as const;
}

export function beforeSendFailure(code: 'transport_deadline_elapsed' | 'render_failed') {
  return { ...refusal(code), detail: code, retryable: true, ambiguous: false, preAcceptance: true };
}

export function deliveryKey(
  authority: TenantAuthority,
  periodId: string
): ExpiryDeliveryKey | null {
  try {
    const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
    if (purpose === 'scheduled-work' && principal === null && tenantId === accessTenantId) {
      return { tenantId, periodId };
    }
    return null;
  } catch {
    return null;
  }
}

export function matchesKey(
  row: ExpiryDeliveryRecord | null,
  key: ExpiryDeliveryKey
): row is ExpiryDeliveryRecord {
  return row !== null && row.tenantId === key.tenantId && row.periodId === key.periodId;
}

/** A queued delivery that is due, or a claimed one whose lease has expired, at the store clock. */
export function isClaimable(row: ExpiryDeliveryState, mark: number) {
  const due = row.state === 'queued' && row.nextAttemptAt !== null && row.nextAttemptAt <= mark;
  const abandoned = row.state === 'claimed' && row.lease !== null && row.lease.expiresAt <= mark;
  return due || abandoned;
}

/**
 * The person became a member again while the claim waited for the subscription. Nothing is written:
 * the notice stays due and the next run locks the user in the right order.
 */
export function isLeftForNextRun(
  row: Pick<ExpiryDeliveryState, 'attempts'>,
  period: { memberReturned?: boolean }
) {
  return period.memberReturned === true && row.attempts < MAX_ATTEMPTS;
}

export function failureState(
  attempts: number,
  now: number,
  code: string,
  retryable = true
): ExpiryDeliveryState {
  const retry = retryable && attempts < MAX_ATTEMPTS;
  const delay = Math.min(MAX_BACKOFF_MS, INITIAL_BACKOFF_MS * 2 ** (attempts - 1));
  return {
    state: retry ? 'queued' : 'failed',
    attempts,
    nextAttemptAt: retry ? now + delay : null,
    terminalAt: retry ? null : now,
    lease: null,
    authorization: null,
    code,
  };
}
