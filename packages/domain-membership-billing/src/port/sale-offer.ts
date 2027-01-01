import type { TenantTransaction } from '@interdomestik/database';
import {
  exchangeRateBooks,
  exchangeRates,
  legalEntities,
  membershipPlans,
  membershipPlanVersions,
  user,
} from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import { leadCash } from './lead-cash-sale';
import { toMkdMinor } from './money';
import { hasLegalTerms } from './plan-versions';
import {
  matchesSaleActor,
  saleRoles,
  sessionPrincipal,
  type SaleActor,
  type SalePrincipal,
} from './sale-authority';
import { getSaleOfferInputSchema, type SaleInput } from './sale-input';

export async function readSaleOffer(
  tx: TenantTransaction,
  principal: SalePrincipal,
  planId: string
) {
  const { tenantId, userId } = principal;
  const currentVersionId = tx
    .select({ id: membershipPlanVersions.id })
    .from(membershipPlanVersions)
    .where(
      withTenant(
        tenantId,
        membershipPlanVersions.tenantId,
        and(
          eq(membershipPlanVersions.planId, membershipPlans.id),
          isNull(membershipPlanVersions.withdrawnAt)
        )
      )
    )
    .orderBy(desc(membershipPlanVersions.version))
    .limit(1);

  const [snapshot] = await tx
    .select({
      planId: membershipPlans.id,
      active: membershipPlans.isActive,
      version: {
        id: membershipPlanVersions.id,
        planId: membershipPlanVersions.planId,
        legalEntityId: membershipPlanVersions.legalEntityId,
        tier: membershipPlanVersions.tier,
        membersIncluded: membershipPlanVersions.membersIncluded,
        listPriceMinor: membershipPlanVersions.listPriceMinor,
        priceCurrency: membershipPlanVersions.priceCurrency,
      },
      entity: legalEntities,
      rate: {
        id: exchangeRates.id,
        bookId: exchangeRates.bookId,
        rate: exchangeRates.rate,
        base: exchangeRates.base,
        quote: exchangeRates.quote,
        effectiveOn: exchangeRates.effectiveOn,
      },
      rateVerified: sql<boolean>`coalesce(sale_rate.ready, false)`,
    })
    .from(user)
    .leftJoin(
      membershipPlans,
      withTenant(tenantId, membershipPlans.tenantId, eq(membershipPlans.id, planId))
    )
    .leftJoin(
      membershipPlanVersions,
      withTenant(
        tenantId,
        membershipPlanVersions.tenantId,
        eq(membershipPlanVersions.id, currentVersionId)
      )
    )
    .leftJoin(
      legalEntities,
      withTenant(
        tenantId,
        legalEntities.tenantId,
        eq(legalEntities.id, membershipPlanVersions.legalEntityId)
      )
    )
    .leftJoin(
      exchangeRateBooks,
      withTenant(
        tenantId,
        exchangeRateBooks.tenantId,
        and(eq(exchangeRateBooks.base, 'EUR'), eq(exchangeRateBooks.quote, 'MKD'))
      )
    )
    .leftJoin(
      sql`public.membership_sale_rate_at(${tenantId}, ${exchangeRateBooks.id}) as sale_rate`,
      sql`true`
    )
    .leftJoin(
      exchangeRates,
      withTenant(
        tenantId,
        exchangeRates.tenantId,
        and(
          eq(exchangeRates.bookId, exchangeRateBooks.id),
          sql`${exchangeRates.id} = sale_rate.rate_id`
        )
      )
    )
    .where(withTenant(tenantId, user.tenantId, eq(user.id, userId)));

  if (!snapshot) return { ok: false, code: 'forbidden' } as const;
  if (!snapshot.planId) return { ok: false, code: 'not_found' } as const;
  const { active, version, entity, rate } = snapshot;
  if (
    !active ||
    !version ||
    !entity?.governingLaw ||
    !entity.termsVersion ||
    !hasLegalTerms(entity) ||
    (version.tier !== 'basic' && version.tier !== 'standard') ||
    version.membersIncluded !== 1
  ) {
    return { ok: false, code: 'stale_offer' } as const;
  }
  return {
    ok: true,
    version,
    rate,
    rateVerified: snapshot.rateVerified,
    governingLaw: entity.governingLaw,
    termsVersion: entity.termsVersion,
  } as const;
}

export function validateSaleOffer(
  offer: Awaited<ReturnType<typeof readSaleOffer>>,
  input: SaleInput,
  book: { id: string } | undefined
) {
  if (!offer.ok && offer.code === 'forbidden') return offer;
  if (
    !offer.ok ||
    offer.version.id !== input.planVersionId ||
    offer.termsVersion !== input.termsVersion
  ) {
    return { ok: false, code: 'stale_offer' } as const;
  }
  const { version, rate, termsVersion, governingLaw } = offer;
  if (!book || !rate) return { ok: false, code: 'rate_unavailable' } as const;
  if (rate.bookId !== book.id || rate.id !== input.rateId) {
    return { ok: false, code: 'stale_rate' } as const;
  }
  const amountMkdMinor = toMkdMinor(version.listPriceMinor, rate.rate);
  if (amountMkdMinor <= 0n) return { ok: false, code: 'rate_unavailable' } as const;
  if (amountMkdMinor !== input.amountMkdMinor) return { ok: false, code: 'invalid' } as const;
  if (!offer.rateVerified) return { ok: false, code: 'stale_rate' } as const;
  return { ok: true, version, rate, termsVersion, governingLaw, amountMkdMinor } as const;
}

function saleOfferPrincipal(authority: TenantAuthority, actor?: SaleActor) {
  const principal = sessionPrincipal(authority, saleRoles);
  return principal && (!actor || matchesSaleActor(principal, actor)) ? principal : null;
}

async function quotePlan(tx: TenantTransaction, principal: SalePrincipal, planId: string) {
  const result = await readSaleOffer(tx, principal, planId);
  if (!result.ok) return result;
  const { version, rate, governingLaw, termsVersion } = result;
  if (!rate) return { ok: false, code: 'rate_unavailable' } as const;
  const amountMkdMinor = toMkdMinor(version.listPriceMinor, rate.rate);
  if (amountMkdMinor <= 0n) return { ok: false, code: 'rate_unavailable' } as const;
  if (!result.rateVerified) return { ok: false, code: 'stale_rate' } as const;
  const { listPriceMinor, priceCurrency } = version;
  const cash = leadCash({
    governingLaw,
    listPriceMinor,
    priceCurrency,
    amountMkdMinor,
    rateQuote: rate.quote,
  });
  return {
    ok: true,
    tier: version.tier,
    offer: {
      planVersionId: version.id,
      listPriceMinor,
      priceCurrency,
      legalEntityId: version.legalEntityId,
      termsVersion,
      rateId: rate.id,
      rateEffectiveOn: rate.effectiveOn,
      amountMkdMinor,
      /** What an agent takes from a lead for this offer; null where cash has no rule. */
      collectionCurrency: cash?.currency ?? null,
    },
  } as const;
}

export async function getSaleOffer(authority: TenantAuthority, input: unknown, actor?: SaleActor) {
  const principal = saleOfferPrincipal(authority, actor);
  if (!principal) return { ok: false, code: 'forbidden' } as const;
  const parsed = getSaleOfferInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' } as const;
  return withTenantAuthority(authority, async tx => {
    const result = await quotePlan(tx, principal, parsed.data.planId);
    return result.ok ? ({ ok: true, offer: result.offer } as const) : result;
  });
}

type QuotedPlan = Extract<Awaited<ReturnType<typeof quotePlan>>, { ok: true }>;

export async function listSaleOffers(authority: TenantAuthority, actor?: SaleActor) {
  const principal = saleOfferPrincipal(authority, actor);
  if (!principal) return { ok: false, code: 'forbidden' } as const;
  return withTenantAuthority(authority, async tx => {
    const { tenantId, userId } = principal;
    const plans = await tx
      .select({ planId: membershipPlans.id })
      .from(user)
      .leftJoin(
        membershipPlans,
        withTenant(tenantId, membershipPlans.tenantId, eq(membershipPlans.isActive, true))
      )
      .where(withTenant(tenantId, user.tenantId, eq(user.id, userId)))
      .orderBy(membershipPlans.id);
    if (plans.length === 0) return { ok: false, code: 'forbidden' } as const;

    const offers: Array<{ planId: string } & Pick<QuotedPlan, 'tier' | 'offer'>> = [];
    for (const { planId } of plans) {
      if (planId === null) continue;
      const result = await quotePlan(tx, principal, planId);
      if (result.ok) {
        offers.push({ planId, tier: result.tier, offer: result.offer });
      } else if (result.code !== 'not_found' && result.code !== 'stale_offer') {
        return result;
      }
    }
    return { ok: true, offers } as const;
  });
}
