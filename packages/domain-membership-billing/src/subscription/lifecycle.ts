/** The pure lifecycle rules. They import nothing, so the coverage evaluator can use them too. */
export type MembershipLifecycleStatus =
  'active' | 'trialing' | 'active_in_grace' | 'grace_expired' | 'scheduled_cancel' | 'canceled';

export type LifecycleStatus = MembershipLifecycleStatus;
export type MembershipLifecycleBucket = MembershipLifecycleStatus | 'none';

export type MembershipLifecycleInput =
  | {
      status?: string | null;
      cancelAtPeriodEnd?: boolean | null;
      gracePeriodEndsAt?: Date | null;
      currentPeriodEnd?: Date | null;
    }
  | null
  | undefined;

export function getMembershipLifecycleBucket(args: {
  subscription: MembershipLifecycleInput;
  now?: Date;
}): MembershipLifecycleBucket {
  if (!args.subscription) return 'none';

  return deriveMembershipStatus(args.subscription, args.now ?? new Date());
}

export function getMembershipAccessBucket(args: {
  subscription: MembershipLifecycleInput;
  now: Date;
}): MembershipLifecycleBucket {
  const { subscription, now } = args;
  if (
    (subscription?.status === 'active' || subscription?.status === 'trialing') &&
    subscription.currentPeriodEnd
  ) {
    return subscription.currentPeriodEnd.getTime() > now.getTime()
      ? getMembershipLifecycleBucket(args)
      : 'canceled';
  }
  return getMembershipLifecycleBucket(args);
}

export function deriveMembershipStatus(
  subscription: NonNullable<MembershipLifecycleInput>,
  now: Date = new Date()
): MembershipLifecycleStatus {
  const status = subscription.status;
  if (status === 'canceled' || status === 'paused' || status === 'expired') return 'canceled';

  if (status === 'past_due') {
    return isSubscriptionInsideGracePeriod({
      gracePeriodEndsAt: subscription.gracePeriodEndsAt ?? null,
      now,
    })
      ? 'active_in_grace'
      : 'grace_expired';
  }

  if (subscription.cancelAtPeriodEnd === true && (status === 'active' || status === 'trialing')) {
    return 'scheduled_cancel';
  }

  if (status === 'trialing') return 'trialing';
  if (status === 'active') return 'active';

  return 'canceled';
}

export function membershipLifecycleGrantsAccess(bucket: MembershipLifecycleBucket): boolean {
  return (
    bucket === 'active' ||
    bucket === 'trialing' ||
    bucket === 'active_in_grace' ||
    bucket === 'scheduled_cancel'
  );
}

export function isSubscriptionInsideGracePeriod(args: {
  gracePeriodEndsAt: Date | null;
  now: Date;
}): boolean {
  const gracePeriodEndsAt = args.gracePeriodEndsAt;
  if (!gracePeriodEndsAt) return false;

  return args.now.getTime() < gracePeriodEndsAt.getTime();
}
