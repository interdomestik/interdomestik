import { and, eq, subscriptions, type DomainEventTx } from '@interdomestik/database';

import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

import { RetryablePaddleWebhookError } from '../errors';
import { persistPastDueEffects, type PastDueEffectInput } from './dunning-effects';
import {
  lockSubscriptionEventOrder,
  type PaddleSubscriptionEventOrder,
} from './subscription-event-order';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

/** Dunning state read under the row lock of the ordered past-due write. */
export type LockedDunningState = {
  id: string;
  tenantId: string;
  userId: string;
  dunningAttemptCount: number | null;
  pastDueAt: Date | null;
  gracePeriodEndsAt: Date | null;
};

export type OrderedPastDueResult<TState> =
  { kind: 'apply'; state: TState } | { kind: 'replayed' | 'stale' };

/**
 * Applies an entity-scoped `subscription.past_due` snapshot to the exact existing
 * provider subscription row. The ordering decision, dunning counters derived from the
 * locked row, the ordering marker and the past-due effects (audit and email intent,
 * derived from the state by `effects` without the transaction) commit in one
 * transaction; stale and replayed events write nothing.
 */
export async function persistOrderedPastDueSubscription<
  TState extends { values: Partial<typeof subscriptions.$inferInsert> },
>(args: {
  order: PaddleSubscriptionEventOrder;
  providerSubscriptionId: string;
  subscriptionId: string;
  authority: TenantAuthority;
  buildState: (locked: LockedDunningState) => TState;
  effects: (state: TState) => PastDueEffectInput;
}): Promise<OrderedPastDueResult<TState>> {
  const { tenantId } = readTenantAuthority(args.authority);
  // db-access-guard: tenant-scoped -- reason: tenantId from canonical Paddle context constrains the locked dunning update.
  return withTenantAuthority(args.authority, async (tx): Promise<OrderedPastDueResult<TState>> => {
    const decision = await lockSubscriptionEventOrder(tx as DomainEventTx, {
      order: args.order,
      providerSubscriptionId: args.providerSubscriptionId,
      requireExactAggregate: true,
      subscriptionId: args.subscriptionId,
      tenantId,
    });
    if (decision.kind !== 'apply') return { kind: decision.kind };

    const rowScope = and(
      eq(subscriptions.id, args.subscriptionId),
      eq(subscriptions.tenantId, tenantId)
    );
    // db-access-guard: tenant-scoped -- reason: row already locked by this tenant-scoped transaction.
    const [locked] = await tx
      .select({
        id: subscriptions.id,
        tenantId: subscriptions.tenantId,
        userId: subscriptions.userId,
        dunningAttemptCount: subscriptions.dunningAttemptCount,
        pastDueAt: subscriptions.pastDueAt,
        gracePeriodEndsAt: subscriptions.gracePeriodEndsAt,
      })
      .from(subscriptions)
      .where(rowScope);
    if (!locked) {
      throw new RetryablePaddleWebhookError(
        `Paddle subscription ${args.providerSubscriptionId} lost its locked row`
      );
    }
    if (locked.tenantId !== tenantId) {
      throw new RetryablePaddleWebhookError(
        `Paddle subscription ${args.providerSubscriptionId} tenant conflict: locked=${locked.tenantId} authority=${tenantId}`
      );
    }

    const state = args.buildState(locked);
    const { userId: resolvedOwner, tenantId: stateTenant, ...updates } = state.values;
    if (stateTenant !== undefined && stateTenant !== tenantId) {
      throw new RetryablePaddleWebhookError(
        `Paddle subscription ${args.providerSubscriptionId} past_due tenant conflict`
      );
    }
    if (!resolvedOwner || locked.userId !== resolvedOwner) {
      throw new RetryablePaddleWebhookError(
        `Paddle subscription ${args.providerSubscriptionId} locked owner changed`
      );
    }
    // db-access-guard: tenant-scoped -- reason: tenantId from canonical Paddle context constrains dunning update.
    const updatedRows = await tx
      .update(subscriptions)
      .set({
        ...updates,
        provider: 'paddle',
        providerEventOccurredAt: args.order.occurredAt,
        providerEventId: args.order.providerEventId,
      })
      .where(and(rowScope, eq(subscriptions.userId, resolvedOwner)))
      .returning({ id: subscriptions.id });
    if (updatedRows.length !== 1) {
      throw new RetryablePaddleWebhookError(
        `Paddle subscription ${args.providerSubscriptionId} dunning update requires one row for the resolved owner`
      );
    }
    const effects = args.effects(state);
    await persistPastDueEffects(tx as DomainEventTx, {
      authority: args.authority,
      order: args.order,
      providerSubscriptionId: args.providerSubscriptionId,
      subscriptionId: args.subscriptionId,
      userId: effects.userId,
      newDunningCount: effects.newDunningCount,
      gracePeriodEnd: effects.gracePeriodEnd,
      request: effects.request,
      coverageCopy: effects.coverageCopy,
    });
    return { kind: 'apply', state };
  });
}
