import { describe, expect, it } from 'vitest';

import { leadCash } from './lead-cash-sale';

const sale = {
  governingLaw: 'XK',
  listPriceMinor: 12_000n,
  priceCurrency: 'EUR',
  amountMkdMinor: 738_000n,
  rateQuote: 'MKD',
};
type Sale = Parameters<typeof leadCash>[0];

describe('the cash an agent takes for a sale', () => {
  it('is the euro price in Kosovo and the denar amount in North Macedonia', () => {
    expect(leadCash(sale)).toEqual({ minor: 12_000n, currency: 'EUR' });
    expect(leadCash({ ...sale, governingLaw: 'MK' })).toEqual({
      minor: 738_000n,
      currency: 'MKD',
    });
  });

  it('takes the largest amount an attempt can hold', () => {
    const largest = 2_147_483_647n;
    expect(leadCash({ ...sale, listPriceMinor: largest })?.minor).toBe(largest);
    expect(leadCash({ ...sale, governingLaw: 'MK', amountMkdMinor: largest })?.minor).toBe(largest);
    // The accounting amount of a Kosovo sale is not what the agent collects.
    expect(leadCash({ ...sale, amountMkdMinor: largest + 1n })?.currency).toBe('EUR');
  });

  it.each<[string, Partial<Sale>]>([
    ['a missing law', { governingLaw: '' }],
    ['the tenant code of Kosovo', { governingLaw: 'KS' }],
    ['another country', { governingLaw: 'AL' }],
    ['a law in small letters', { governingLaw: 'mk' }],
    ['a Kosovo sale without its list price', { listPriceMinor: null }],
    ['a Kosovo sale priced in denar', { priceCurrency: 'MKD' }],
    ['a Kosovo sale of nothing', { listPriceMinor: 0n }],
    ['a Kosovo sale below zero', { listPriceMinor: -1n }],
    ['a Macedonian sale with a euro quote', { governingLaw: 'MK', rateQuote: 'EUR' }],
    ['a Macedonian sale of nothing', { governingLaw: 'MK', amountMkdMinor: 0n }],
    ['a Kosovo sale above the attempt range', { listPriceMinor: 2_147_483_648n }],
    [
      'a Macedonian sale above the attempt range',
      { governingLaw: 'MK', listPriceMinor: 35_000_000n, amountMkdMinor: 2_152_500_000n },
    ],
  ])('is refused for %s', (_label, change) => {
    expect(leadCash({ ...sale, ...change })).toBeNull();
  });
});
