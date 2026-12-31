import type { TenantTransaction } from '@interdomestik/database';
import { membershipSales } from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, isNull } from 'drizzle-orm';

type CashSaleLink = { saleId: string | null; leadId: string; amount: number; currency: string };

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
          eq(membershipSales.amountMkdMinor, BigInt(attempt.amount)),
          eq(membershipSales.rateQuote, attempt.currency),
          isNull(membershipSales.voidedAt)
        )
      )
    )
    .for('share');
  if (sale?.tier === 'basic' || sale?.tier === 'standard') return { ...sale, tier: sale.tier };
  return undefined;
}
