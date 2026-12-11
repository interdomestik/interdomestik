import { randomUUID } from 'node:crypto';

import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { sendEmailOutcome } from '@interdomestik/domain-communications/email';
import {
  authorizeVerifiedRecipientInTx,
  captureVerifiedRecipientInTx,
} from '@interdomestik/domain-communications/recipient-locale';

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
  // `monotonic` (milliseconds, never steps backwards) measures elapsed time from just before the
  // authorization write to the end of the transport call, so the commit and its response are
  // charged to the store-derived budget. Every due, abandoned, lease and authorization decision
  // uses the store clock read under the row lock.
  const {
    transport,
    timeoutMs,
    finishReserveMs,
    render,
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
          // A stored outcome means the provider answered and the notice waits for reconciliation.
          // Without one, the authorizing run may still be sending: that is not held, and the
          // authorization stays untouched either way.
          return refusal(row.code !== null ? 'reconciliation_required' : 'authorization_in_flight');
        }

        const mark = locked.clock;
        const due =
          row.state === 'queued' && row.nextAttemptAt !== null && row.nextAttemptAt <= mark;
        const abandoned =
          row.state === 'claimed' && row.lease !== null && row.lease.expiresAt <= mark;
        if (!due && !abandoned) return refusal('lease_unavailable');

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
    } catch {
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
      const transportDeadline = Math.min(mark + timeoutMs, row.lease.expiresAt - finishReserveMs);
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

      // The store sets the authorization time and the deadline; the worker uses what it returns.
      // The timer starts before the write: the store clock it returns is sampled after this
      // point, so everything measured from here (write, commit, response) is charged.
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
        // The authorization is committed: whatever the provider answered, even a definite
        // rejection, the notice is held with the code for reconciliation. Only a path outside the
        // runtime role may requeue it; the worker never does.
        next = { ...row, code: outcome.code };
      }
      if (!(await saveDeliveryInTx(tx, locked, next, context(expected.leaseToken)))) {
        return refusal('lease_lost');
      }
      // The outcome is stored: a failure here is a held notice, not a lost step.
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
      // Evaluated after commit returned: the budget already includes the write and the commit.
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
      } catch {
        return await finish(authority, key, authorization, beforeSendFailure('render_failed'));
      }
      const remaining = authorization.transportDeadline - elapsed();
      const outcome =
        remaining > 0
          ? await sendEmailOutcome(transport, verifiedEmail, message, {
              idempotencyKey: reference,
              timeoutMs: remaining,
            })
          : beforeSendFailure('transport_deadline_elapsed');
      return await finish(authority, key, authorization, outcome);
    } catch {
      // An unconfirmed authorization stops before handoff. A failed finish leaves the drain intact.
      return refusal('expiry_operational_failure');
    }
  }

  return { claim, dispatch };
}

export type { EligiblePeriod } from '../period-eligibility/types';
