import type { TenantTransaction } from '@interdomestik/database';
import { membershipSales } from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, isNull } from 'drizzle-orm';

type CashSaleLink = { saleId: string | null; leadId: string; amount: number; currency: string };
type FrozenMoney = Pick<
  typeof membershipSales.$inferSelect,
  'governingLaw' | 'listPriceMinor' | 'priceCurrency' | 'amountMkdMinor' | 'rateQuote'
>;

/** An attempt stores its amount as a PostgreSQL integer. */
const LARGEST_ATTEMPT = 2_147_483_647n;

function money<Currency extends 'EUR' | 'MKD'>(
  minor: bigint | null,
  stored: string,
  currency: Currency
) {
  const payable = minor !== null && minor > 0n && minor <= LARGEST_ATTEMPT;
  return payable && stored === currency ? { minor, currency } : null;
}

/**
 * The one rule for the cash an agent takes from a lead: the euro price of a Kosovo sale, the denar
 * amount of a Macedonian sale. No other law has a collection currency, and no attempt can hold an
 * amount above its range: both give no cash sale, so the offer is not for cash either.
 * The trigger of migration 0136 repeats this rule for every approval.
 */
export function leadCash(sale: FrozenMoney) {
  switch (sale.governingLaw) {
    case 'XK':
      return money(sale.listPriceMinor, sale.priceCurrency, 'EUR');
    case 'MK':
      return money(sale.amountMkdMinor, sale.rateQuote, 'MKD');
    default:
      return null;
  }
}

export async function lockLeadCashSaleInTx(
  tx: TenantTransaction,
  tenantId: string,
  attempt: CashSaleLink
) {
  if (attempt.saleId === null) return undefined;
  const [sale] = await tx
    .select({
      id: membershipSales.id,
      planId: membershipSales.planId,
      tier: membershipSales.planTier,
      governingLaw: membershipSales.governingLaw,
      listPriceMinor: membershipSales.listPriceMinor,
      priceCurrency: membershipSales.priceCurrency,
      amountMkdMinor: membershipSales.amountMkdMinor,
      rateQuote: membershipSales.rateQuote,
    })
    .from(membershipSales)
    .where(
      withTenant(
        tenantId,
        membershipSales.tenantId,
        and(
          eq(membershipSales.id, attempt.saleId),
          eq(membershipSales.leadId, attempt.leadId),
          eq(membershipSales.kind, 'individual'),
          eq(membershipSales.channel, 'cash'),
          isNull(membershipSales.voidedAt)
        )
      )
    )
    .for('share');
  const cash = sale && leadCash(sale);
  if (cash?.minor !== BigInt(attempt.amount) || cash.currency !== attempt.currency) {
    return undefined;
  }
  const { id, planId, tier } = sale;
  if (tier === 'basic' || tier === 'standard') return { id, planId, tier };
  return undefined;
}
