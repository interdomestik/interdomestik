import { addMonths } from '../port/calendar';

/** Why an active membership does not meet the eligibility test of its kind (DIRECTION, WP-07). */
export type ActivationFault =
  | 'no_payment'
  | 'trial'
  | 'recorder_unknown'
  | 'recorder_verified_own_cash'
  | 'payment_of_another_period'
  | 'company_payment_not_stored';

/** A payment attempt of the lead that became this member; only succeeded attempts are read. */
export type PaymentFact = Readonly<{
  method: 'card' | 'cash';
  providerTransactionId: string | null;
  /** The person who recorded the cash. */
  recorderId: string | null;
  verifierId: string | null;
  settledAt: Date;
}>;

export type ActiveSubscription = Readonly<{
  status: string;
  provider: string | null;
  providerSubscriptionId: string | null;
  /** The newest signed provider event that was applied to the row. */
  providerEventId: string | null;
  currentPeriodEnd: Date | null;
}>;

function cashFault({ recorderId, verifierId }: PaymentFact): ActivationFault | null {
  if (!verifierId) return 'no_payment';
  if (!recorderId) return 'recorder_unknown';
  return recorderId === verifierId ? 'recorder_verified_own_cash' : null;
}

function paymentFault(payment: PaymentFact, periodEnd: Date | null): ActivationFault | null {
  const unverified = payment.method === 'cash' ? cashFault(payment) : null;
  if (unverified) return unverified;
  if (payment.method === 'card' && !payment.providerTransactionId) return 'no_payment';
  // One payment covers one year. The extra month leaves room between payment and activation.
  const covers = periodEnd !== null && periodEnd <= addMonths(payment.settledAt, 13);
  return covers ? null : 'payment_of_another_period';
}

/**
 * The test for a member whose access comes from a subscription row. Null means verified. One good
 * payment is enough; without one the first fault found is named.
 */
export function judgeSubscription(
  subscription: ActiveSubscription,
  payments: readonly PaymentFact[]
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
  const faults = payments.map(payment => paymentFault(payment, subscription.currentPeriodEnd));
  return faults.includes(null) ? null : (faults[0] ?? 'no_payment');
}
