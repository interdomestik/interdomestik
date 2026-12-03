import { and, eq, subscriptions, type DomainEventTx } from '@interdomestik/database';

import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

import { findPaddleSubscriptionInTenant } from '../../subscription';
import { RetryablePaddleWebhookError } from '../errors';
import type { InternalSubscriptionStatus } from '../subscription-status';
import { recordMembershipSubscriptionChangedEvent } from './subscription-event';
import {
  decideInitialSubscriptionEventOrder,
  lockSubscriptionEventOrder,
  type PaddleSubscriptionEventOrder,
  type SubscriptionEventOrderDecision,
} from './subscription-event-order';
import {
  assertSubscriptionMatchesContext,
  isUniqueViolation,
  mapToSubscriptionValues,
  normalizeExistingStatus,
  type CanonicalMembershipPlanState,
  type ExistingSubscription,
} from './subscription-values';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

type UpsertSubscriptionArgs = {
  agentId?: string | null;
  branchId?: string;
  existingSub?: ExistingSubscription | null;
  mappedStatus: InternalSubscriptionStatus;
  /** Signed provider ordering evidence; required on the entity-scoped path. */
  order?: PaddleSubscriptionEventOrder;
  planState: CanonicalMembershipPlanState;
  providerEventId?: string;
  sub: any;
  authority: TenantAuthority;
  userId: string;
};

type SubscriptionWriteArgs = {
  agentId?: string | null;
  branchId?: string;
  eventId?: string;
  order?: PaddleSubscriptionEventOrder;
  sub: any;
  authority: TenantAuthority;
  userId: string;
  values: ReturnType<typeof mapToSubscriptionValues>;
};

/** `stale` marks an older provider event that wrote nothing and must emit no effects. */
export type UpsertSubscriptionResult = {
  subscriptionId: string;
  effectsApplied: boolean;
  stale?: true;
};

export async function upsertSubscription(
  args: UpsertSubscriptionArgs
): Promise<UpsertSubscriptionResult> {
  const {
    sub,
    authority,
    userId,
    agentId,
    branchId,
    existingSub,
    mappedStatus,
    order,
    planState,
    providerEventId,
  } = args;
  const { tenantId } = readTenantAuthority(authority);
  const values = mapToSubscriptionValues(sub, mappedStatus, planState);
  const existingSubscription = await resolveSubscriptionForUpsert({
    existingSub,
    authority,
    userId,
  });
  const eventId = deterministicSubscriptionEventId(
    tenantId,
    order?.providerEventId ?? providerEventId
  );
  const writeArgs = { agentId, branchId, eventId, order, sub, authority, userId, values };

  if (existingSubscription) {
    return persistExistingSubscription(existingSubscription, writeArgs);
  }

  try {
    const outcome = await persistSubscriptionInsert(writeArgs);
    if (outcome === 'stale') {
      return { subscriptionId: sub.id as string, effectsApplied: false, stale: true };
    }
    return { subscriptionId: sub.id as string, effectsApplied: true };
  } catch (error) {
    return recoverSubscriptionInsert(error, writeArgs);
  }
}

async function recoverSubscriptionInsert(
  error: unknown,
  args: SubscriptionWriteArgs
): Promise<UpsertSubscriptionResult> {
  const replay = isDomainEventReplay(error, args.eventId);
  if (!replay && !isUniqueViolation(error)) throw error;
  const existing = await findExistingSubscription(args.sub.id, args.userId, args.authority);
  if (replay) {
    if (!existing) throw error;
    return { subscriptionId: existing.id, effectsApplied: false };
  }
  if (!existing) throw error;
  return persistExistingSubscription(existing, args);
}

async function persistExistingSubscription(
  subscription: ExistingSubscription,
  args: SubscriptionWriteArgs
): Promise<UpsertSubscriptionResult> {
  try {
    const outcome = await persistSubscriptionUpdate(subscription, args);
    if (outcome === 'stale') {
      return { subscriptionId: subscription.id, effectsApplied: false, stale: true };
    }
    return { subscriptionId: subscription.id, effectsApplied: outcome === 'apply' };
  } catch (error) {
    if (!isDomainEventReplay(error, args.eventId)) throw error;
    return { subscriptionId: subscription.id, effectsApplied: false };
  }
}

export async function resolveSubscriptionForUpsert(args: {
  existingSub?: ExistingSubscription | null;
  authority: TenantAuthority;
  userId: string;
}): Promise<ExistingSubscription | null | undefined> {
  return args.existingSub ?? findExistingSubscriptionForUser(args.userId, args.authority);
}

async function persistSubscriptionInsert(args: SubscriptionWriteArgs): Promise<'apply' | 'stale'> {
  const { tenantId } = readTenantAuthority(args.authority);
  // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values.
  return withTenantAuthority(args.authority, async tx => {
    if (args.order) {
      const decision = await decideInitialSubscriptionEventOrder(tx as DomainEventTx, {
        order: args.order,
        providerSubscriptionId: args.sub.id,
        tenantId,
      });
      if (decision === 'stale') return decision;
    }
    // db-access-guard: tenant-scoped -- reason: tenantId from canonical Paddle context is inserted.
    await tx.insert(subscriptions).values({
      id: args.sub.id,
      tenantId,
      userId: args.userId,
      agentId: args.agentId,
      branchId: args.branchId,
      providerSubscriptionId: args.sub.id,
      ...args.values,
      ...providerEventOrderValues(args.order),
    });
    await recordMembershipSubscriptionChangedEvent(tx as DomainEventTx, {
      cancelAtPeriodEnd: args.values.cancelAtPeriodEnd,
      fromStatus: 'none',
      id: args.eventId,
      now: args.values.updatedAt,
      subscriptionId: args.sub.id,
      tenantId,
      toStatus: args.values.status,
    });
    return 'apply';
  });
}

async function persistSubscriptionUpdate(
  subscription: ExistingSubscription,
  args: SubscriptionWriteArgs
): Promise<SubscriptionEventOrderDecision['kind']> {
  const { tenantId } = readTenantAuthority(args.authority);
  assertSubscriptionMatchesContext(subscription, {
    subId: args.sub.id,
    tenantId,
    userId: args.userId,
  });
  return withTenantAuthority(
    args.authority,
    async (tx): Promise<SubscriptionEventOrderDecision['kind']> => {
      let fromStatus = subscription.status;
      if (args.order) {
        // The ordering decision, snapshot, marker and domain event commit atomically
        // under the row lock; an older concurrent event re-reads the newer marker.
        const decision = await lockSubscriptionEventOrder(tx as DomainEventTx, {
          domainEventId: subscriptionChangedEventId(tenantId, args.order.providerEventId),
          order: args.order,
          providerSubscriptionId: args.sub.id,
          subscriptionId: subscription.id,
          tenantId,
        });
        if (decision.kind !== 'apply') return decision.kind;
        fromStatus = decision.fromStatus;
      }
      // db-access-guard: tenant-scoped -- reason: tenantId from canonical Paddle context constrains update.
      const updatedRows = await tx
        .update(subscriptions)
        .set({
          agentId: args.agentId,
          branchId: args.branchId,
          providerSubscriptionId: args.sub.id,
          ...args.values,
          ...providerEventOrderValues(args.order),
        })
        .where(
          and(
            eq(subscriptions.id, subscription.id),
            eq(subscriptions.tenantId, tenantId),
            eq(subscriptions.userId, args.userId)
          )
        )
        .returning({ id: subscriptions.id });
      if (updatedRows.length !== 1)
        throw new RetryablePaddleWebhookError(
          `Paddle subscription ${args.sub.id} update requires one row for the resolved owner`
        );
      await recordMembershipSubscriptionChangedEvent(tx as DomainEventTx, {
        cancelAtPeriodEnd: args.values.cancelAtPeriodEnd,
        fromStatus: normalizeExistingStatus(fromStatus),
        id: args.eventId,
        now: args.values.updatedAt,
        subscriptionId: subscription.id,
        tenantId,
        toStatus: args.values.status,
      });
      return 'apply';
    }
  );
}

function providerEventOrderValues(order: PaddleSubscriptionEventOrder | undefined) {
  return order
    ? { providerEventOccurredAt: order.occurredAt, providerEventId: order.providerEventId }
    : {};
}

async function findExistingSubscription(subId: string, userId: string, authority: TenantAuthority) {
  return (
    (await findPaddleSubscriptionInTenant(subId, authority)) ??
    (await findExistingSubscriptionForUser(userId, authority))
  );
}

async function findExistingSubscriptionForUser(userId: string, authority: TenantAuthority) {
  const { tenantId } = readTenantAuthority(authority);
  // db-access-guard: tenant-scoped -- reason: tenantId from canonical Paddle context constrains fallback lookup.
  return withTenantAuthority(
    authority,
    async tx =>
      await tx.query.subscriptions.findFirst({
        where: (subs, { and: andFn, eq: eqFn }) =>
          andFn(eqFn(subs.userId, userId), eqFn(subs.tenantId, tenantId)),
        columns: { id: true, status: true, tenantId: true, userId: true },
      })
  );
}

function deterministicSubscriptionEventId(
  tenantId: string,
  providerEventId: string | undefined
): string | undefined {
  return providerEventId ? subscriptionChangedEventId(tenantId, providerEventId) : undefined;
}

function subscriptionChangedEventId(tenantId: string, providerEventId: string): string {
  return `paddle:${tenantId}:${providerEventId}:subscription-changed`;
}

function isDomainEventReplay(error: unknown, eventId: string | undefined): boolean {
  if (!eventId || !isUniqueViolation(error)) return false;
  const candidate = error as { constraint?: unknown; constraint_name?: unknown };
  const constraint = candidate.constraint ?? candidate.constraint_name;
  return constraint === 'domain_events_pkey' || constraint === 'domain_events_tenant_id_id_uq';
}
