import { lastCoveredDay, skopjeDate } from '../port/calendar';
import { isNoticeDue } from './notice-day';

/**
 * How far ahead the queue reads. It only narrows the query: from the start of a notice day to the
 * latest end with that last covered day are never 34 days. `isNoticeDue` decides.
 */
export const RENEWAL_NOTICE_READ_DAYS = 34;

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
  /** The last covered civil day in Europe/Skopje, the date every screen shows the member. */
  periodEnd: string;
};

/**
 * Sponsor coverage has its own notice (sponsors/mail-producers.ts), a cancelled or ending-by-choice
 * membership is not told to renew, and a membership without access has nothing to renew.
 * A subscription row is one per member: a renewal moves its end date and starts a new period.
 * The notice is due from one calendar month before the last covered day through that day.
 */
export function isRenewalNoticeDue(subscription: RenewalSubscription, now: Date): boolean {
  const end = subscription.currentPeriodEnd;
  if (!end || subscription.provider === 'group_sponsor') return false;
  if (subscription.status !== 'active' && subscription.status !== 'trialing') return false;
  if (subscription.cancelAtPeriodEnd === true || subscription.canceledAt !== null) return false;
  return end.getTime() > now.getTime() && isNoticeDue(lastCoveredDay(end), skopjeDate(now));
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
      const periodEnd = lastCoveredDay(subscription.currentPeriodEnd as Date);
      return {
        subscriptionId: subscription.id,
        memberUserId: subscription.userId,
        periodEnd,
      };
    });
}
