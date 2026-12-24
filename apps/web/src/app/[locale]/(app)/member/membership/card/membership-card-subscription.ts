import type { MembershipProof } from '@interdomestik/domain-membership-billing/membership-hierarchy';
import type {
  CoverageSubscription,
  EffectiveMembership,
} from '@interdomestik/domain-membership-billing/sponsor-coverage';
import {
  getMembershipAccessBucket,
  membershipLifecycleGrantsAccess,
} from '@interdomestik/domain-membership-billing';

/** The proof with the start of its period, so the card never names a day before the cover began. */
export type MemberCardSubscription = MembershipProof & { readonly currentPeriodStart: Date | null };

export type MemberCardSubscriptionInput =
  | {
      readonly status?: string | null;
      readonly planId?: string | null;
      readonly currentPeriodStart: Date | null;
      readonly currentPeriodEnd?: Date | null;
      readonly gracePeriodEndsAt?: Date | null;
    }
  | null
  | undefined;

export function toMemberCardSubscription(
  subscription: MemberCardSubscriptionInput,
  now = new Date()
): MemberCardSubscription | null {
  if (!subscription?.planId) return null;
  if (!membershipLifecycleGrantsAccess(getMembershipAccessBucket({ subscription, now }))) {
    return null;
  }

  if (subscription.status === 'active') {
    return {
      kind: 'membership_proof',
      status: 'active',
      planId: subscription.planId,
      currentPeriodStart: subscription.currentPeriodStart ?? null,
      currentPeriodEnd: subscription.currentPeriodEnd ?? null,
      gracePeriodEndsAt: subscription.gracePeriodEndsAt ?? null,
    };
  }

  if (subscription.status !== 'past_due') return null;

  const gracePeriodEndsAt = subscription.gracePeriodEndsAt ?? null;
  if (!gracePeriodEndsAt) return null;

  return {
    kind: 'membership_proof',
    status: 'past_due',
    planId: subscription.planId,
    currentPeriodStart: subscription.currentPeriodStart ?? null,
    currentPeriodEnd: subscription.currentPeriodEnd ?? null,
    gracePeriodEndsAt,
  };
}

type CardEffectiveMembership = EffectiveMembership<
  CoverageSubscription & NonNullable<MemberCardSubscriptionInput>
>;

/**
 * The one card-eligibility rule, shared by the card page and the membership page's link to it:
 * projects an already resolved effective membership (sponsor coverage or a direct subscription)
 * as card proof, or null when the card page would redirect back.
 */
export function resolveCardSubscription(
  effective: CardEffectiveMembership | null | undefined,
  now = new Date()
): MemberCardSubscription | null {
  if (effective?.source === 'sponsor') {
    return toMemberCardSubscription(
      {
        ...effective.lifecycle,
        planId: effective.planId,
        currentPeriodStart: effective.windowStart,
        currentPeriodEnd: effective.windowEnd,
      },
      now
    );
  }
  if (effective?.source === 'subscription') {
    return toMemberCardSubscription(effective.subscription, now);
  }
  return null;
}
