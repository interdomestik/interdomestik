import { describe, expect, it } from 'vitest';

import {
  judgeSubscription,
  type ActiveSubscription,
  type PaymentFact,
  type SaleFact,
} from './judge-activation';

const settledAt = new Date('2026-12-01T10:00:00Z');
const cash: PaymentFact = {
  saleId: null,
  method: 'cash',
  amountMinor: 10_000,
  currency: 'EUR',
  providerTransactionId: null,
  recorderId: 'agent',
  verifierId: 'manager',
  settledAt,
};
const card: PaymentFact = { ...cash, method: 'card', providerTransactionId: 'txn' };
const sale: SaleFact = {
  id: 'sale-a',
  priceMinor: 10_000n,
  currency: 'EUR',
  cash: null,
  soldAt: settledAt,
};
const row: ActiveSubscription = {
  id: 'sub-historical',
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

describe('the eligibility test of a subscription made from a linked cash sale', () => {
  const bound: ActiveSubscription = { ...row, id: 'sub_sale_sale-a' };
  const markets = [
    ['Kosovo', { minor: 12_000n, currency: 'EUR' }, { minor: 738_000n, currency: 'MKD' }],
    ['North Macedonia', { minor: 738_000n, currency: 'MKD' }, { minor: 12_000n, currency: 'EUR' }],
  ] as const;

  describe.each(markets)('in %s', (_market, collected, crossed) => {
    const own: SaleFact = { ...sale, priceMinor: 12_000n, cash: collected };
    const other: SaleFact = { ...own, id: 'sale-b' };
    const paid: PaymentFact = {
      ...cash,
      saleId: 'sale-a',
      amountMinor: Number(collected.minor),
      currency: collected.currency,
    };

    it('accepts the cash of its own sale, whatever else the member bought', () => {
      expect(judgeSubscription(bound, [paid], [own])).toBeNull();
      const dearer = { ...other, priceMinor: 20_000n, cash: { ...collected, minor: 1n } };
      expect(judgeSubscription(bound, [paid], [dearer, own])).toBeNull();
    });

    it('never takes another sale or the payment of another sale for its own', () => {
      expect(judgeSubscription(bound, [paid], [other])).toBe('sale_amount_unknown');
      expect(judgeSubscription(bound, [{ ...paid, saleId: 'sale-b' }], [own, other])).toBe(
        'no_payment'
      );
      expect(judgeSubscription(bound, [{ ...paid, saleId: null }], [own])).toBe('no_payment');
      expect(judgeSubscription(row, [paid], [own])).toBe('no_payment');
    });

    it('names crossed money, a wrong amount and a sale of an unknown market', () => {
      const wrong = { ...paid, amountMinor: Number(crossed.minor), currency: crossed.currency };
      expect(judgeSubscription(bound, [wrong], [own])).toBe('payment_differs_from_sale');
      expect(judgeSubscription(bound, [{ ...paid, amountMinor: 1 }], [own])).toBe(
        'payment_differs_from_sale'
      );
      expect(judgeSubscription(bound, [paid], [{ ...own, cash: null }])).toBe(
        'payment_differs_from_sale'
      );
    });

    it('keeps the second person and the period', () => {
      expect(judgeSubscription(bound, [{ ...paid, verifierId: 'agent' }], [own])).toBe(
        'recorder_verified_own_cash'
      );
      const late = { ...bound, currentPeriodEnd: new Date('2028-11-30T23:00:00Z') };
      expect(judgeSubscription(late, [paid], [own])).toBe('payment_of_another_period');
    });
  });
});
