import { describe, expect, it } from 'vitest';

import {
  judgeSubscription,
  type ActiveSubscription,
  type PaymentFact,
  type SaleFact,
} from './judge-activation';

const settledAt = new Date('2026-12-01T10:00:00Z');
const cash: PaymentFact = {
  method: 'cash',
  amountMinor: 10_000,
  currency: 'EUR',
  providerTransactionId: null,
  recorderId: 'agent',
  verifierId: 'manager',
  settledAt,
};
const card: PaymentFact = { ...cash, method: 'card', providerTransactionId: 'txn' };
const sale: SaleFact = { priceMinor: 10_000n, currency: 'EUR', soldAt: settledAt };
const row: ActiveSubscription = {
  status: 'active',
  provider: 'paddle',
  providerSubscriptionId: null,
  providerEventId: null,
  currentPeriodEnd: new Date('2027-11-30T23:00:00Z'),
};

describe('the eligibility test of an active subscription', () => {
  it.each<[string, Partial<ActiveSubscription>, PaymentFact[]]>([
    ['cash verified by a second person', {}, [cash]],
    ['a settled card payment', {}, [{ ...card, recorderId: null, verifierId: null }]],
    ['an applied provider event', { providerSubscriptionId: 'sub', providerEventId: 'evt' }, []],
    ['one good payment beside a bad one', {}, [{ ...cash, recorderId: null }, cash]],
  ])('accepts %s', (_label, change, payments) => {
    expect(judgeSubscription({ ...row, ...change }, payments, [sale])).toBeNull();
  });

  it.each<[string, Partial<ActiveSubscription>, PaymentFact[]]>([
    ['no_payment', {}, []],
    ['no_payment', {}, [{ ...cash, verifierId: null }]],
    ['no_payment', {}, [{ ...card, providerTransactionId: null }]],
    // The column default names a provider; without the provider's ids that proves nothing.
    ['no_payment', { providerSubscriptionId: 'sub' }, []],
    ['recorder_unknown', {}, [{ ...cash, recorderId: null }]],
    ['recorder_verified_own_cash', {}, [{ ...cash, verifierId: 'agent' }]],
    ['payment_of_another_period', { currentPeriodEnd: new Date('2028-11-30T23:00:00Z') }, [cash]],
    ['payment_of_another_period', { currentPeriodEnd: null }, [cash]],
    ['trial', { status: 'trialing' }, [cash]],
  ])('names %s', (fault, change, payments) => {
    expect(judgeSubscription({ ...row, ...change }, payments, [sale])).toBe(fault);
  });

  it.each<[string, Partial<PaymentFact>, SaleFact[]]>([
    ['payment_differs_from_sale', { amountMinor: 5_000 }, [sale]],
    ['payment_differs_from_sale', { amountMinor: 0 }, [{ ...sale, priceMinor: 0n }]],
    ['payment_differs_from_sale', { currency: 'MKD' }, [sale]],
    ['payment_differs_from_sale', { currency: '' }, [{ ...sale, currency: '' }]],
    ['payment_differs_from_sale', {}, [sale, { ...sale, priceMinor: 12_000n }]],
    ['sale_amount_unknown', {}, []],
    // The sale of an earlier year does not say what this year costs.
    ['sale_amount_unknown', {}, [{ ...sale, soldAt: new Date('2025-10-01T10:00:00Z') }]],
    // Nor does a sale of the next year, from the moment on which this period ends.
    ['sale_amount_unknown', {}, [{ ...sale, soldAt: new Date('2027-12-02T10:00:00Z') }]],
    ['sale_amount_unknown', {}, [{ ...sale, soldAt: new Date('2027-11-30T23:00:00Z') }]],
    ['payment_of_another_period', { settledAt: new Date('2027-12-02T10:00:00Z') }, [sale]],
  ])('names %s when the payment does not match the sale', (fault, change, sales) => {
    expect(judgeSubscription(row, [{ ...cash, ...change }], sales)).toBe(fault);
    expect(judgeSubscription(row, [{ ...card, ...change }], sales)).toBe(fault);
  });

  it('accepts the exact amount beside the sale of an earlier year', () => {
    const earlier = { ...sale, priceMinor: 5_000n, soldAt: new Date('2025-10-01T10:00:00Z') };
    expect(judgeSubscription(row, [cash], [earlier, sale])).toBeNull();
  });

  it('accepts the exact amount beside the sale of the next year', () => {
    const next = { ...sale, priceMinor: 12_000n, soldAt: new Date('2027-12-02T10:00:00Z') };
    expect(judgeSubscription(row, [cash], [sale, next])).toBeNull();
  });
});
