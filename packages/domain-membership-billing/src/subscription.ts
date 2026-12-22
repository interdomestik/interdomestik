import {
  and,
  authorizePaddleTenant,
  eq,
  resolvePaddleSubscriptionOwner,
  subscriptions,
  user,
  type TenantTransaction,
} from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

import { PaddleSubscriptionReferenceAmbiguousError } from './paddle-webhooks/errors';
import type { EffectiveMembership } from './sponsor-coverage/evaluate';
import { resolveEffectiveMembership, type SubscriptionRow } from './sponsor-coverage/resolve';
import { lockPerson } from './sponsors/handover-worker';

import {
  getMembershipAccessBucket,
  membershipLifecycleGrantsAccess,
} from './subscription/lifecycle-reporting';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

/**
 * Checks if a user has an active membership that grants access to benefits.
 * Access-active lifecycle buckets:
 * - active
 * - trialing
 * - active_in_grace
 * - scheduled_cancel
 *
 * @param userId - The user ID to check
 * @param authority - Tenant authority of the caller; the lookup is scoped to its tenant
 */
export async function hasActiveMembership(
  userId: string,
  authority: TenantAuthority
): Promise<boolean> {
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, async tx => {
    const now = new Date();
    const memberships = await resolveEffectiveMembership(tx, tenantId, [userId], now);
    const membership = memberships.get(userId);
    return membershipGrantsAccess(membership, now);
  });
}

type ResolvedMembership = EffectiveMembership<SubscriptionRow>;
type CoveredMembership = Exclude<ResolvedMembership, { source: 'none' }>;

function membershipGrantsAccess(
  membership: ResolvedMembership | undefined,
  now: Date
): membership is CoveredMembership {
  if (!membership || membership.source === 'none') return false;
  const subscription =
    membership.source === 'subscription' ? membership.subscription : membership.lifecycle;
  return membershipLifecycleGrantsAccess(getMembershipAccessBucket({ subscription, now }));
}

export type LockedEntitlement =
  { ok: true; membership: CoveredMembership } | { ok: false; code: 'MEMBERSHIP_REQUIRED' };

/** A person has at most one subscription row, so a second round already settles the usual race. */
const ENTITLEMENT_LOCK_ROUNDS = 3;

/**
 * The entitlement check of a member's write, as the first statement of that write's transaction.
 * It takes the coverage locks in their fixed order (person, terms, roster entries, the user row,
 * then the subscription row) and judges coverage in a new statement at the moment the locks are
 * held, so a change of coverage commits wholly before or wholly after the write. The user comes
 * before the subscription because an agent change updates them in that order, and a claim write
 * locks the same user again for its notification. It uses only `tx`, and a
 * failed or timed-out lock is thrown, never reported as a missing membership. `tx` must be
 * READ COMMITTED: an older snapshot would hide what committed during the wait.
 */
export async function lockEntitlementInTx(
  tx: TenantTransaction,
  tenantId: string,
  userId: string
): Promise<LockedEntitlement> {
  await lockPerson(tx, tenantId, userId);
  await tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.tenantId, tenantId), eq(user.id, userId)))
    .for('share');
  return judgeLockedCoverage(tx, tenantId, userId, ENTITLEMENT_LOCK_ROUNDS);
}

/**
 * Locks the subscription row that exists now, then reads coverage. A first subscription takes no
 * person lock, so it can commit between the two statements. The read then rests on a row nobody
 * holds: lock again and read again, and throw when the rounds are used up.
 */
async function judgeLockedCoverage(
  tx: TenantTransaction,
  tenantId: string,
  userId: string,
  rounds: number
): Promise<LockedEntitlement> {
  if (rounds === 0) throw new Error('Entitlement not decided: the subscription kept changing');
  const locked = await tx
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(and(eq(subscriptions.tenantId, tenantId), eq(subscriptions.userId, userId)))
    .for('share');
  const now = new Date();
  const membership = (await resolveEffectiveMembership(tx, tenantId, [userId], now)).get(userId);
  if (!membershipGrantsAccess(membership, now)) return { ok: false, code: 'MEMBERSHIP_REQUIRED' };
  if (
    membership.source === 'subscription' &&
    !locked.some(({ id }) => id === membership.subscription.id)
  ) {
    return judgeLockedCoverage(tx, tenantId, userId, rounds - 1);
  }
  return { ok: true, membership };
}

export type PaddleSubscriptionLookup = {
  subscription: typeof subscriptions.$inferSelect;
  /** The `paddle-webhook` authority minted from the resolver-produced owner of this subscription. */
  authority: TenantAuthority;
};

/**
 * Webhook lookup of a subscription by an exact provider reference. The resolver names the owning
 * tenant/id (ambiguity is a terminal conflict, never "not found"); the owner is authorized with the
 * verified delivery and the subscription is read inside that tenant. The returned authority is the
 * one the row was read under, so callers reuse it for every later effect on the same tenant.
 */
export async function findPaddleSubscriptionByReference(
  reference: string | null | undefined,
  delivery: IngressCapability<'paddle-delivery'>
): Promise<PaddleSubscriptionLookup | null> {
  const normalizedReference = reference?.trim();
  if (!normalizedReference) {
    return null;
  }

  const owner = await resolvePaddleSubscriptionOwner(normalizedReference);
  if (owner === 'ambiguous') {
    throw new PaddleSubscriptionReferenceAmbiguousError(normalizedReference);
  }
  if (!owner) {
    return null;
  }

  const authority = authorizePaddleTenant(delivery, owner);
  const { tenantId } = readTenantAuthority(authority);
  const subscription = await withTenantAuthority(authority, tx =>
    tx.query.subscriptions.findFirst({
      where: (subs, { and: andFn, eq: eqFn }) =>
        andFn(eqFn(subs.tenantId, tenantId), eqFn(subs.id, owner.subscriptionId)),
    })
  );
  if (!subscription) {
    return null;
  }
  if (subscription.tenantId !== tenantId) {
    throw new Error(
      `Paddle subscription ${subscription.id} tenant conflict: record=${subscription.tenantId} authority=${tenantId}`
    );
  }
  return { subscription, authority };
}

/**
 * Race-recovery lookup of a subscription by provider reference inside a tenant the caller already
 * holds an authority for. The tenant is the authority's; it never comes from the reference.
 */
export async function findPaddleSubscriptionInTenant(
  reference: string | null | undefined,
  authority: TenantAuthority
) {
  const normalizedReference = reference?.trim();
  if (!normalizedReference) {
    return null;
  }
  const { tenantId } = readTenantAuthority(authority);

  return withTenantAuthority(authority, tx =>
    tx.query.subscriptions.findFirst({
      where: (subs, { and: andFn, eq: eqFn, or: orFn }) =>
        andFn(
          eqFn(subs.tenantId, tenantId),
          orFn(
            eqFn(subs.id, normalizedReference),
            eqFn(subs.providerSubscriptionId, normalizedReference)
          )
        ),
    })
  );
}

export function resolveProviderSubscriptionHandle(subscription: {
  id: string;
  providerSubscriptionId?: string | null;
}) {
  const providerSubscriptionId = subscription.providerSubscriptionId?.trim();
  return providerSubscriptionId && providerSubscriptionId.length > 0
    ? providerSubscriptionId
    : subscription.id;
}

export async function getActiveSubscription(
  userId: string,
  authority: TenantAuthority
): Promise<typeof subscriptions.$inferSelect | null> {
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, async tx => {
    const now = new Date();
    const memberships = await resolveEffectiveMembership(tx, tenantId, [userId], now);
    const membership = memberships.get(userId);
    if (!membership || membership.source === 'none') return null;
    if (membership.source === 'subscription') {
      const sub = membership.subscription;
      return membershipLifecycleGrantsAccess(getMembershipAccessBucket({ subscription: sub, now }))
        ? sub
        : null;
    }
    // A period has no subscription row; an old row of the same person must not stand in for it.
    if (membership.source === 'period') return null;
    const sub = await tx.query.subscriptions.findFirst({
      where: and(eq(subscriptions.userId, userId), eq(subscriptions.tenantId, tenantId)),
    });
    if (!sub) return null;
    return {
      ...sub,
      ...membership.lifecycle,
      planId: membership.planId,
      planKey: membership.planKey,
      currentPeriodStart: membership.windowStart,
      currentPeriodEnd: membership.windowEnd,
    };
  });
}
