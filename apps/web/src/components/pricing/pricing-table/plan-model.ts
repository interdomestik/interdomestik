import { formatPublicPlanPrice, PUBLIC_PLANS, type PublicPlanId } from '@/lib/public-plans';

import { PLAN_IDS } from './types';
import type { PricingPlan, ResolvedCheckoutPriceIds, TranslateFn } from './types';

export function findPlanById<TPlan extends { id: string }>(
  plans: readonly TPlan[],
  planId: string | null
): TPlan | null {
  return planId ? (plans.find(plan => plan.id === planId) ?? null) : null;
}

export function getPublicPlanDisplay(id: PublicPlanId, t: TranslateFn, locale: string) {
  const plan = PUBLIC_PLANS[id];
  return {
    name: t(plan.nameKey),
    summary: t(plan.summaryKey, plan.limit === null ? undefined : { limit: plan.limit }),
    price: formatPublicPlanPrice(id, locale),
    period: plan.annualPriceCents === 0 ? undefined : t('page.annual'),
  };
}

export function buildPricingPlans(args: {
  t: TranslateFn;
  priceIds: ResolvedCheckoutPriceIds;
  locale: string;
}): PricingPlan[] {
  const { t, priceIds, locale } = args;

  return PLAN_IDS.map(id => ({
    id,
    priceId: priceIds[`${id}Year`],
    name: t(PUBLIC_PLANS[id].nameKey),
    price: formatPublicPlanPrice(id, locale),
    period: t(`${id}.period`),
    description: t(`${id}.description`),
  }));
}
