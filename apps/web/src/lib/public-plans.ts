/**
 * Checkout quote handoff follow-up. Sales stay closed until checkout verifies that its
 * actual total matches the displayed annual price.
 */
import { formatEuro } from '@/lib/utils/currency';

type PublicPlan = Readonly<{
  nameKey: string;
  summaryKey: string;
  annualPriceCents: number;
  limit: number | null;
  choice: 'free-start' | 'checkout' | 'business-request';
}>;

export const PUBLIC_PLAN_ORDER = ['free', 'standard', 'family', 'business'] as const;

export const PUBLIC_PLANS = {
  free: {
    nameKey: 'page.free',
    summaryKey: 'page.freeSummary',
    annualPriceCents: 0,
    limit: null,
    choice: 'free-start',
  },
  standard: {
    nameKey: 'standard.name',
    summaryKey: 'page.standardSummary',
    annualPriceCents: 2000,
    limit: null,
    choice: 'checkout',
  },
  family: {
    nameKey: 'family.name',
    summaryKey: 'page.familySummary',
    annualPriceCents: 3500,
    limit: 5,
    choice: 'checkout',
  },
  business: {
    nameKey: 'business.name',
    summaryKey: 'page.businessSummary',
    annualPriceCents: 9500,
    limit: 10,
    choice: 'business-request',
  },
} as const satisfies Record<PublicPlanId, PublicPlan>;

export type PublicPlanId = (typeof PUBLIC_PLAN_ORDER)[number];

export function formatPublicPlanPrice(id: PublicPlanId, locale: string) {
  const cents = PUBLIC_PLANS[id].annualPriceCents;
  return formatEuro(cents / 100, locale, cents % 100 === 0 ? 0 : 2);
}

/** Contract for the proposed checkout handoff. It requires a quote from checkout itself. */
export function checkPublicPlanCheckoutQuote(
  plan: 'standard' | 'family',
  quote: Readonly<{ totalMinorUnits: number; currency: string }> | null
) {
  if (quote?.currency !== 'EUR' || quote.totalMinorUnits !== PUBLIC_PLANS[plan].annualPriceCents) {
    return { ok: false, errorKey: 'checkoutUnavailable' } as const;
  }
  return { ok: true, quote } as const;
}
