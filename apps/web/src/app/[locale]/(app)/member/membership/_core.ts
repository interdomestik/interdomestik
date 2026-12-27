import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { isAgent } from '@/lib/roles.core';
import { PUBLIC_PLANS, PUBLIC_PLAN_ORDER, type PublicPlanId } from '@/lib/public-plans';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  getMembershipAccessBucket,
  membershipLifecycleGrantsAccess,
} from '@interdomestik/domain-membership-billing';
import { resolveEffectiveMembership } from '@interdomestik/domain-membership-billing/sponsor-coverage';
import { listLeavableSponsorEntries } from '@interdomestik/domain-membership-billing/sponsors/opt-out';
import {
  and,
  eq,
  isNull,
  subscriptions,
  membershipPlans,
  type documents,
} from '@interdomestik/database';
import {
  resolveCardSubscription,
  type MemberCardSubscription,
} from './card/membership-card-subscription';
import { attachMembershipEntityDisclosure, type SubscriptionRecord } from './_entity-disclosure';

export type { SubscriptionRecord } from './_entity-disclosure';

export type MembershipDunningState = {
  isPastDue: boolean;
  isInGracePeriod: boolean;
  isGraceExpired: boolean;
  daysRemaining: number;
};

export type MembershipPageModel = {
  subscription: SubscriptionRecord | null;
  dunning: MembershipDunningState;
};

export async function getMembershipPageModelCore(args: {
  userId: string;
  tenantId: string | null | undefined;
  now?: Date;
}): Promise<MembershipPageModel> {
  const records = await getMemberSubscriptionsCore(args);
  const subscription = records[0] ?? null;

  return {
    subscription,
    dunning: computeDunningState({
      subscription,
      now: args.now,
    }),
  };
}

export type MemberMembershipOverview = {
  subscriptions: SubscriptionRecord[];
  /** Card proof from the same resolved membership the card page reads; null when it redirects. */
  cardSubscription: MemberCardSubscription | null;
  publicOffer?: { subscriptionId: string; planId: PublicPlanId };
};

/** A fresh result per refusal, so no caller can mutate what another refusal returns. */
const emptyOverview = (): MemberMembershipOverview => ({
  subscriptions: [],
  cardSubscription: null,
});

/** What a screen says about a membership follows the rule that opens and closes the services. */
const grantsAccess = (subscription: SubscriptionRecord, now: Date) =>
  membershipLifecycleGrantsAccess(getMembershipAccessBucket({ subscription, now }));

/** Match the current public offer without adding offer fields to the workspace plan or card proof. */
function matchPublicOffer(
  row: typeof subscriptions.$inferSelect & {
    plan: typeof membershipPlans.$inferSelect | null;
  }
) {
  const { plan } = row;
  const planId = PUBLIC_PLAN_ORDER.find(id => id !== 'free' && id === row.planId);
  if (
    !planId ||
    !plan ||
    plan.id !== row.planKey ||
    plan.tenantId !== row.tenantId ||
    plan.tier !== planId ||
    !plan.isActive ||
    plan.interval !== 'year' ||
    plan.currency !== 'EUR' ||
    Math.round(Number(plan.price) * 100) !== PUBLIC_PLANS[planId].annualPriceCents
  )
    return undefined;
  return { subscriptionId: row.id, planId };
}

export async function getMemberSubscriptionsCore(args: {
  userId: string;
  tenantId: string | null | undefined;
  now?: Date;
}): Promise<SubscriptionRecord[]> {
  return (await getMemberMembershipOverviewCore(args)).subscriptions;
}

/**
 * The membership page's read: the subscription records plus card eligibility, both derived from
 * one effective-membership resolution so a sponsored member without a subscription row still
 * gets the card link when the card page renders.
 */
export async function getMemberMembershipOverviewCore(args: {
  userId: string;
  tenantId: string | null | undefined;
  now?: Date;
}): Promise<MemberMembershipOverview> {
  if (!args.tenantId) return emptyOverview();
  const admission = await requireAdmittedMember();
  if (!admission.ok || admission.authorized.session.user.id !== args.userId) return emptyOverview();
  const { authority } = admission.authorized;
  const { tenantId } = readTenantAuthority(authority);
  if (tenantId !== args.tenantId) return emptyOverview();
  const now = args.now ?? new Date();
  return withTenantAuthority(authority, async tx => {
    const resolved = await resolveEffectiveMembership(tx, tenantId, [args.userId], now);
    const effective = resolved.get(args.userId);
    const cardSubscription = resolveCardSubscription(effective, now);
    const records = await tx.query.subscriptions.findMany({
      where: and(eq(subscriptions.userId, args.userId), eq(subscriptions.tenantId, tenantId)),
      with: { plan: true },
      orderBy: (table, { desc }) => [desc(table.createdAt)],
    });
    const row =
      effective?.source === 'subscription'
        ? records.find(record => record.id === effective.subscription.id)
        : records[0];
    if (!row) return { subscriptions: [], cardSubscription };
    if (effective?.source === 'sponsor') {
      const plan = await tx.query.membershipPlans.findFirst({
        where: and(
          eq(membershipPlans.tenantId, tenantId),
          eq(membershipPlans.id, effective.planKey)
        ),
      });
      const record = await attachMembershipEntityDisclosure(
        {
          ...row,
          ...effective.lifecycle,
          planId: effective.planId,
          planKey: effective.planKey,
          currentPeriodStart: effective.windowStart,
          currentPeriodEnd: effective.windowEnd,
          canceledAt: null,
          plan: plan ?? null,
        },
        { tx, tenantId, coverage: effective }
      );
      return {
        subscriptions: [
          { ...record, sponsorCoverage: effective, grantsAccess: grantsAccess(record, now) },
        ],
        cardSubscription,
      };
    }
    const direct = effective?.source === 'subscription' ? effective.subscription : null;
    const directPeriodEnded =
      (direct?.status === 'active' || direct?.status === 'trialing') &&
      getMembershipAccessBucket({ subscription: direct, now }) === 'canceled';
    const record = await attachMembershipEntityDisclosure({
      ...row,
      ...direct,
      plan: row.plan,
      ...(direct ? {} : { status: 'expired' as const }),
    });
    const [leaveEntryId] = await listLeavableSponsorEntries(tx, tenantId, args.userId, now);
    const subscription = {
      ...record,
      grantsAccess: grantsAccess(record, now),
      ...(directPeriodEnded ? { coverageStatus: 'expired' as const } : {}),
      ...(leaveEntryId ? { sponsorLeaveEntryId: leaveEntryId } : {}),
    };
    const publicOffer = direct ? matchPublicOffer({ ...direct, plan: row.plan }) : undefined;
    return {
      subscriptions: [subscription],
      cardSubscription,
      ...(publicOffer ? { publicOffer } : {}),
    };
  });
}

/**
 * A sponsorship the member may leave (§3.6), read on its own so an account bound to a pending or
 * future entry is offered the leave action before any subscription row exists.
 */
export async function getMemberLeavableSponsorEntryCore(args: {
  userId: string;
  tenantId: string | null | undefined;
  now?: Date;
}): Promise<string | null> {
  if (!args.tenantId) return null;
  const admission = await requireAdmittedMember();
  if (!admission.ok || admission.authorized.session.user.id !== args.userId) return null;
  const { authority } = admission.authorized;
  const { tenantId } = readTenantAuthority(authority);
  if (tenantId !== args.tenantId) return null;
  const [entryId] = await withTenantAuthority(authority, tx =>
    listLeavableSponsorEntries(tx, tenantId, args.userId, args.now ?? new Date())
  );
  return entryId ?? null;
}

export function computeDunningState(args: {
  subscription: SubscriptionDunningInput;
  now?: Date;
}): MembershipDunningState {
  const now = args.now ?? new Date();
  const subscription = args.subscription;

  const isPastDue = subscription?.status === 'past_due';
  const gracePeriodEndsAt = subscription?.gracePeriodEndsAt ?? null;

  const isInGracePeriod =
    isPastDue && !!gracePeriodEndsAt && !isGracePeriodExpired({ endDate: gracePeriodEndsAt, now });

  const daysRemaining = getDaysRemaining({ endDate: gracePeriodEndsAt, now });

  const isGraceExpired = isPastDue && isGracePeriodExpired({ endDate: gracePeriodEndsAt, now });

  return {
    isPastDue,
    isInGracePeriod,
    isGraceExpired,
    daysRemaining,
  };
}

export function getDaysRemaining(args: { endDate: Date | null; now?: Date }): number {
  const endDate = args.endDate;
  if (!endDate) return 0;
  const now = args.now ?? new Date();
  const diff = endDate.getTime() - now.getTime();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

export function isGracePeriodExpired(args: { endDate: Date | null; now?: Date }): boolean {
  const endDate = args.endDate;
  if (!endDate) return false;
  const now = args.now ?? new Date();
  return now.getTime() > endDate.getTime();
}

type SubscriptionDunningInput = DunningSubscription | null | undefined;
type DunningSubscription = { status?: string | null; gracePeriodEndsAt?: Date | null };

export async function getMemberDocumentsCore(args: {
  userId: string;
  tenantId: string | null | undefined;
}): Promise<(typeof documents.$inferSelect)[]> {
  const tenantId = args.tenantId;
  if (!tenantId) {
    return [];
  }

  const admission = await requireAdmittedMember();
  if (!admission.ok) return [];
  const { authority, session } = admission.authorized;
  if (isAgent(session.user.role) || session.user.id !== args.userId) return [];
  if (!authority || readTenantAuthority(authority).tenantId !== tenantId) return [];
  return withTenantAuthority(authority, db =>
    db.query.documents.findMany({
      where: (docs, { and: andFn, eq: eqFn }) =>
        andFn(
          eqFn(docs.entityType, 'member'),
          eqFn(docs.entityId, args.userId),
          eqFn(docs.tenantId, tenantId),
          isNull(docs.deletedAt)
        ),
      orderBy: (docs, { desc }) => [desc(docs.uploadedAt)],
    })
  );
}
