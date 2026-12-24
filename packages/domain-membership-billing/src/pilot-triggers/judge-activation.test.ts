import { describe, expect, it } from 'vitest';

import { judgeSubscription, type ActiveSubscription, type PaymentFact } from './judge-activation';

const settledAt = new Date('2026-12-01T10:00:00Z');
const cash: PaymentFact = {
  method: 'cash',
  providerTransactionId: null,
  recorderId: 'agent',
  verifierId: 'manager',
  settledAt,
};
const card: PaymentFact = { ...cash, method: 'card', providerTransactionId: 'txn' };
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
    expect(judgeSubscription({ ...row, ...change }, payments)).toBeNull();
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
    expect(judgeSubscription({ ...row, ...change }, payments)).toBe(fault);
  });
});
