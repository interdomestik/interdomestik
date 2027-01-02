import { paysSaleAmount } from '../period-eligibility/predicate';
import { addMonths } from '../port/calendar';

/** Why an active membership does not meet the eligibility test of its kind (DIRECTION, WP-07). */
export type ActivationFault =
  | 'no_payment'
  | 'trial'
  | 'recorder_unknown'
  | 'recorder_verified_own_cash'
  | 'payment_of_another_period'
  | 'sale_amount_unknown'
  | 'payment_differs_from_sale'
  | 'company_payment_not_stored';

/** A payment attempt of the lead that became this member; only succeeded attempts are read. */
export type PaymentFact = Readonly<{
  /** The sale this payment belongs to; null for a payment from before the sale link. */
  saleId: string | null;
  method: 'card' | 'cash';
  amountMinor: number;
  currency: string;
  providerTransactionId: string | null;
  /** The person who recorded the cash. */
  recorderId: string | null;
  verifierId: string | null;
  settledAt: Date;
}>;

/** A recorded sale to this member, or to the lead that became this member, that is not voided. */
export type SaleFact = Readonly<{
  id: string;
  priceMinor: bigint;
  currency: string;
  /** What the agent had to take for it, if it is an individual cash sale of a known market. */
  cash: Readonly<{ minor: bigint; currency: string }> | null;
  soldAt: Date;
}>;

export type ActiveSubscription = Readonly<{
  id: string;
  status: string;
  provider: string | null;
  providerSubscriptionId: string | null;
  /** The newest signed provider event that was applied to the row. */
  providerEventId: string | null;
  currentPeriodEnd: Date | null;
}>;

/** The conversion of a paid lead names its subscription after the sale. */
const SALE_SUBSCRIPTION = 'sub_sale_';
const saleOf = ({ id }: ActiveSubscription) =>
  id.startsWith(SALE_SUBSCRIPTION) ? id.slice(SALE_SUBSCRIPTION.length) : null;

function cashFault({ recorderId, verifierId }: PaymentFact): ActivationFault | null {
  if (!verifierId) return 'no_payment';
  if (!recorderId) return 'recorder_unknown';
  return recorderId === verifierId ? 'recorder_verified_own_cash' : null;
}

/**
 * One payment or sale covers one year, and none covers a period that ended before it. The extra
 * month leaves room before the activation.
 */
const coversPeriod = (at: Date, periodEnd: Date | null) =>
  periodEnd !== null && at < periodEnd && periodEnd <= addMonths(at, 13);

/** A sale that is not recorded is a fault too: without its amount no payment can be compared. */
function amountFault(
  { saleId, amountMinor, currency }: PaymentFact,
  sales: readonly SaleFact[]
): ActivationFault | null {
  if (sales.length === 0) return 'sale_amount_unknown';
  const paid = sales.every(sale => {
    const due = saleId === null ? { minor: sale.priceMinor, currency: sale.currency } : sale.cash;
    return (
      due !== null &&
      paysSaleAmount({
        amountMinor: due.minor.toString(),
        paymentAmountMinor: amountMinor.toString(),
        currency: due.currency,
        paymentCurrency: currency,
      })
    );
  });
  return paid ? null : 'payment_differs_from_sale';
}

function paymentFault(
  payment: PaymentFact,
  sales: readonly SaleFact[],
  periodEnd: Date | null
): ActivationFault | null {
  const unverified = payment.method === 'cash' ? cashFault(payment) : null;
  if (unverified) return unverified;
  if (payment.method === 'card' && !payment.providerTransactionId) return 'no_payment';
  if (!coversPeriod(payment.settledAt, periodEnd)) return 'payment_of_another_period';
  return amountFault(payment, sales);
}

/**
 * The test for a member whose access comes from a subscription row. Null means verified. One good
 * payment is enough; without one the first fault found is named. A subscription made from a linked
 * sale counts only that sale and its payment. Any other one counts only payments without a link.
 */
export function judgeSubscription(
  subscription: ActiveSubscription,
  payments: readonly PaymentFact[],
  sales: readonly SaleFact[]
): ActivationFault | null {
  if (subscription.status === 'trialing') return 'trial';
  // The column defaults to `paddle`, so only the provider's own ids show a provider sale.
  if (
    subscription.provider === 'paddle' &&
    subscription.providerSubscriptionId &&
    subscription.providerEventId
  ) {
    return null;
  }
  const { currentPeriodEnd } = subscription;
  const ownSale = saleOf(subscription);
  const current = sales.filter(
    sale => (ownSale === null || sale.id === ownSale) && coversPeriod(sale.soldAt, currentPeriodEnd)
  );
  const faults = payments
    .filter(payment => payment.saleId === ownSale)
    .map(payment => paymentFault(payment, current, currentPeriodEnd));
  return faults.includes(null) ? null : (faults[0] ?? 'no_payment');
}
