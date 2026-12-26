import { and, auditLog, eq, leadPaymentAttempts, membershipSales } from '@interdomestik/database';
import { readPilotSwitch } from '@interdomestik/database/pilot-switch';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { gte, isNull, sql } from 'drizzle-orm';

export type SaleWhileClosed = Readonly<{
  source: 'membership_sale' | 'lead_payment_attempt';
  sourceId: string;
}>;

/** `not_covered_sales_open`: the daily list of differences of WP-08 is needed, not this check. */
export type ClosedSalesReport = Readonly<
  { state: 'not_covered_sales_open' } | { state: 'sales_closed'; sales: readonly SaleWhileClosed[] }
>;

/**
 * Suspension trigger (b) while new sales are closed: any sale or payment attempt recorded since the
 * closing. A tenant without a recorded closing never opened sales by the command, so every sale counts.
 */
export async function readSalesWhileClosed(authority: TenantAuthority): Promise<ClosedSalesReport> {
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, async tx => {
    const { state } = await readPilotSwitch(tx, tenantId, 'new_sales');
    if (state === 'open') return { state: 'not_covered_sales_open' };
    // The moment of the real closing. The setting's own time moves with every later save.
    const [closing] = await tx
      .select({ at: auditLog.createdAt })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenantId, tenantId),
          eq(auditLog.action, 'pilot_switch.changed'),
          sql`${auditLog.metadata} ->> 'key' = 'new_sales'`,
          sql`${auditLog.metadata} ->> 'from' = 'open'`,
          sql`${auditLog.metadata} ->> 'to' = 'closed'`
        )
      )
      .orderBy(sql`${auditLog.createdAt} desc nulls last`)
      .limit(1);
    // Stamped when the closing starts, before it takes effect: rather one sale too many than one missed.
    const since = closing?.at ?? new Date(0);
    const sales = await tx
      .select({ sourceId: membershipSales.id })
      .from(membershipSales)
      .where(
        and(
          eq(membershipSales.tenantId, tenantId),
          isNull(membershipSales.voidedAt),
          gte(membershipSales.soldAt, since.toISOString())
        )
      )
      .orderBy(membershipSales.id);
    const attempts = await tx
      .select({ sourceId: leadPaymentAttempts.id })
      .from(leadPaymentAttempts)
      .where(
        and(eq(leadPaymentAttempts.tenantId, tenantId), gte(leadPaymentAttempts.createdAt, since))
      )
      .orderBy(leadPaymentAttempts.id);
    return {
      state: 'sales_closed',
      sales: [
        ...sales.map(row => ({ source: 'membership_sale' as const, ...row })),
        ...attempts.map(row => ({ source: 'lead_payment_attempt' as const, ...row })),
      ],
    };
  });
}
