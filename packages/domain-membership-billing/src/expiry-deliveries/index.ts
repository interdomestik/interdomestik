import { randomUUID } from 'node:crypto';

import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { sendEmailOutcome } from '@interdomestik/domain-communications/email';
import {
  authorizeVerifiedRecipientInTx,
  captureVerifiedRecipientInTx,
} from '@interdomestik/domain-communications/recipient-locale';

import { skopjeDayStart } from '../port/calendar';
import {
  gateInTx,
  lockDeliveryInTx,
  lockEligiblePeriodInTx,
  saveDeliveryInTx,
} from './delivery-queries';
import {
  beforeSendFailure,
  deliveryKey,
  failureState,
  isClaimable,
  isLeftForNextRun,
  LEASE_MS,
  matchesKey,
  MAX_ATTEMPTS,
  refusal,
} from './support';
import type {
  ClaimedExpiryDelivery,
  ExpiryAuthorization,
  ExpiryDeliveryKey,
  ExpiryDeliveryOptions,
  ExpiryDeliveryState,
  ExpirySaveContext,
} from './types';

export type {
  ClaimedExpiryDelivery,
  ExpiryAuthorization,
  ExpiryDeliveryKey,
  ExpiryDeliveryOptions,
  ExpiryDeliveryRecord,
  ExpiryDeliveryState,
  ExpirySaveContext,
  ExpirySaved,
} from './types';

type SuccessfulClaim = {
  readonly ok: true;
  readonly claim: {
    readonly periodId: ClaimedExpiryDelivery['periodId'];
    readonly leaseToken: ReturnType<typeof randomUUID>;
    readonly handle: ClaimedExpiryDelivery['handle'];
  };
};

export function createExpiryDeliveryWorker(options: ExpiryDeliveryOptions) {
  // `monotonic` charges the authorization commit to the budget; the store clock decides all else.
  const {
    transport,
    timeoutMs,
    finishReserveMs,
    render,
    reportError,
    monotonic = () => performance.now(),
  } = options;
  if (![timeoutMs, finishReserveMs].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('Invalid expiry delivery timeout');
  }
  const context = (leaseToken: string | null): ExpirySaveContext => ({
    leaseToken,
    timeoutMs,
    finishReserveMs,
  });

  async function claim(authority: TenantAuthority, periodId: string) {
    const key = deliveryKey(authority, periodId);
    if (!key) return refusal('recipient_missing');
    try {
      return await withTenantAuthority(authority, async tx => {
        if (!(await gateInTx(tx, key.tenantId))) return refusal('gate_closed');
        const period = await lockEligiblePeriodInTx(tx, key);
        if (!period) return refusal('period_unavailable');
        const leaseToken = randomUUID();
        const recipient = period.memberId
          ? await captureVerifiedRecipientInTx(tx, authority, period.memberId, leaseToken)
          : refusal('recipient_missing');
        const locked = await lockDeliveryInTx(tx, key);
        if (!matchesKey(locked, key)) return refusal('lease_unavailable');
        const row = locked.metadata;
        if (row.authorization !== null) {
          // A stored outcome awaits reconciliation. Otherwise the authorizing run may still send.
          return refusal(row.code !== null ? 'reconciliation_required' : 'authorization_in_flight');
        }
        const mark = locked.clock;
        if (!isClaimable(row, mark) || isLeftForNextRun(row, period)) {
          return refusal('lease_unavailable');
        }
        const attempts = row.attempts + 1;
        if (row.attempts >= MAX_ATTEMPTS || !recipient.ok) {
          const code =
            recipient.ok || row.attempts >= MAX_ATTEMPTS ? 'lease_expired' : recipient.code;
          const changed = await saveDeliveryInTx(
            tx,
            locked,
            failureState(Math.min(attempts, MAX_ATTEMPTS), mark, code),
            context(null)
          );
          return changed ? refusal(code) : refusal('lease_lost');
        }
        const changed = await saveDeliveryInTx(
          tx,
          locked,
          {
            state: 'claimed',
            attempts,
            nextAttemptAt: null,
            terminalAt: null,
            lease: { token: leaseToken, expiresAt: mark + LEASE_MS },
            authorization: null,
            code: null,
          },
          context(null)
        );
        if (!changed) return refusal('lease_lost');
        const result: SuccessfulClaim = {
          ok: true,
          claim: { periodId, leaseToken, handle: recipient.handle },
        };
        return result;
      });
    } catch (error) {
      reportError?.(error);
      return refusal('expiry_operational_failure');
    }
  }
  function authorize(
    authority: TenantAuthority,
    key: ExpiryDeliveryKey,
    claim: ClaimedExpiryDelivery
  ) {
    return withTenantAuthority(authority, async tx => {
      if (!(await gateInTx(tx, key.tenantId))) return refusal('gate_closed');
      const period = await lockEligiblePeriodInTx(tx, key);
      if (!period) return refusal('period_unavailable');
      const recipient = period.memberId
        ? await authorizeVerifiedRecipientInTx(
            tx,
            authority,
            period.memberId,
            claim.leaseToken,
            claim.handle
          )
        : refusal('recipient_missing');
      const locked = await lockDeliveryInTx(tx, key);
      if (!matchesKey(locked, key)) return refusal('lease_lost');
      const row = locked.metadata;
      const mark = locked.clock;
      if (row.state !== 'claimed' || !row.lease || row.lease.expiresAt <= mark) {
        return refusal('lease_lost');
      }
      if (row.authorization !== null) return refusal('authorization_exists');
      const transportDeadline = Math.min(
        mark + timeoutMs,
        row.lease.expiresAt - finishReserveMs,
        skopjeDayStart(period.periodEnd, 1).getTime()
      );
      const holder = context(claim.leaseToken);
      if (!recipient.ok || transportDeadline <= mark) {
        const code = recipient.ok ? 'transport_deadline_elapsed' : recipient.code;
        const changed = await saveDeliveryInTx(
          tx,
          locked,
          failureState(row.attempts, mark, code),
          holder
        );
        return changed ? refusal(code) : refusal('lease_lost');
      }
      // Start before the returned store sample to charge the write, commit and response.
      const startedAt = monotonic();
      const saved = await saveDeliveryInTx(
        tx,
        locked,
        {
          ...row,
          authorization: { leaseToken: claim.leaseToken, authorizedAt: mark, transportDeadline },
        },
        holder
      );
      if (!saved?.state.authorization) return refusal('lease_lost');
      return {
        ok: true,
        recipient: recipient.recipient,
        authorization: { ...saved.state.authorization, leaseToken: claim.leaseToken },
        clock: saved.clock,
        startedAt,
        reference: locked.reference,
      } as const;
    });
  }
  async function finish(
    authority: TenantAuthority,
    key: ExpiryDeliveryKey,
    expected: ExpiryAuthorization,
    outcome: Awaited<ReturnType<typeof sendEmailOutcome>>
  ) {
    return withTenantAuthority(authority, async tx => {
      const locked = await lockDeliveryInTx(tx, key);
      if (!matchesKey(locked, key)) return refusal('lease_lost');
      const row = locked.metadata;
      if (
        row.state !== 'claimed' ||
        row.authorization?.authorizedAt !== expected.authorizedAt ||
        row.authorization.transportDeadline !== expected.transportDeadline
      ) {
        return refusal('lease_lost');
      }
      // The store checks the lease token and that the lease is still live.
      const mark = locked.clock;
      let next: ExpiryDeliveryState;
      if (outcome.ok) {
        next = {
          ...row,
          state: 'sent',
          lease: null,
          authorization: null,
          terminalAt: mark,
          code: null,
        };
      } else {
        // Hold the authorized notice with its outcome code for reconciliation.
        next = { ...row, code: outcome.code };
      }
      if (!(await saveDeliveryInTx(tx, locked, next, context(expected.leaseToken)))) {
        return refusal('lease_lost');
      }
      return outcome.ok
        ? ({ ok: true, state: 'sent' } as const)
        : ({ ...refusal(outcome.code), held: true } as const);
    });
  }

  async function dispatch(authority: TenantAuthority, claim: ClaimedExpiryDelivery) {
    const key = deliveryKey(authority, claim.periodId);
    if (!key) return refusal('recipient_missing');
    try {
      const committed = await authorize(authority, key, claim);
      if (!committed.ok) return committed;
      const { authorization, recipient, reference } = committed;
      const elapsed = () => committed.clock + (monotonic() - committed.startedAt);
      if (elapsed() >= authorization.transportDeadline) {
        return await finish(
          authority,
          key,
          authorization,
          beforeSendFailure('transport_deadline_elapsed')
        );
      }
      const verifiedEmail = recipient.email;
      let message: ReturnType<ExpiryDeliveryOptions['render']>;
      try {
        message = render(key.periodId, recipient);
      } catch (error) {
        reportError?.(error);
        return await finish(authority, key, authorization, beforeSendFailure('render_failed'));
      }
      const remaining = authorization.transportDeadline - elapsed();
      const outcome =
        remaining > 0
          ? await sendEmailOutcome(transport, verifiedEmail, message, {
              idempotencyKey: reference,
              timeoutMs: remaining,
              deadlineMs: authorization.transportDeadline,
              deadlineNow: elapsed,
            })
          : beforeSendFailure('transport_deadline_elapsed');
      return await finish(authority, key, authorization, outcome);
    } catch (error) {
      reportError?.(error);
      return refusal('expiry_operational_failure');
    }
  }

  return { claim, dispatch };
}

export type { EligiblePeriod } from '../period-eligibility/types';
