import { skopjeDate } from '../port/calendar';

const DAY_MS = 86_400_000;

/** A notice is due once the period ends within this many days (inclusive). */
export const RENEWAL_NOTICE_DAYS = 30;

/** The subscription facts the notice depends on; a subset of the stored row. */
export type RenewalSubscription = {
  id: string;
  tenantId: string;
  userId: string;
  status: string;
  provider: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean | null;
  canceledAt: Date | null;
};

export type PlannedRenewalNotice = {
  subscriptionId: string;
  memberUserId: string;
  /** The last covered civil day in Europe/Skopje, the date shown to the member. */
  periodEnd: string;
};

/**
 * Sponsor coverage has its own notice (sponsors/mail-producers.ts), a cancelled or ending-by-choice
 * membership is not told to renew, and a membership without access has nothing to renew.
 * A subscription row is one per member: a renewal moves its end date and starts a new period.
 */
export function isRenewalNoticeDue(subscription: RenewalSubscription, now: Date): boolean {
  const end = subscription.currentPeriodEnd;
  if (!end || subscription.provider === 'group_sponsor') return false;
  if (subscription.status !== 'active' && subscription.status !== 'trialing') return false;
  if (subscription.cancelAtPeriodEnd === true || subscription.canceledAt !== null) return false;
  const horizon = now.getTime() + RENEWAL_NOTICE_DAYS * DAY_MS;
  return end.getTime() > now.getTime() && end.getTime() <= horizon;
}

export function planMembershipRenewalNotices(
  tenantId: string,
  subscriptions: readonly RenewalSubscription[],
  now: Date
): PlannedRenewalNotice[] {
  return subscriptions
    .filter(
      subscription => subscription.tenantId === tenantId && isRenewalNoticeDue(subscription, now)
    )
    .map(subscription => {
      const periodEnd = skopjeDate(subscription.currentPeriodEnd as Date);
      return {
        subscriptionId: subscription.id,
        memberUserId: subscription.userId,
        periodEnd,
      };
    });
}
