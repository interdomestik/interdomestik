import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import sq from '@/messages/sq/pricing.json';
import { checkPublicPlanCheckoutQuote, PUBLIC_PLANS, PUBLIC_PLAN_ORDER } from './public-plans';

const sources = join(__dirname, '..');
const euro = '(?:€|EUR|euros?|евра|евро)';
const annualPeriod =
  '(?:\\s*/\\s*(?:year|yr|vit|Jahr|год(?:ишно)?|god(?:išnje)?)|\\s+(?:per year|a year|annually|në vit|годишно|pro Jahr|godišnje))';
const annualPrice = new RegExp(
  `(?:${euro}\\s*\\d+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?\\s*${euro})${annualPeriod}`,
  'iu'
);
const quotedPrice = new RegExp(
  `[\x22\x27\x60](?:${euro}\\s*\\d+(?:[.,]\\d{2})?|\\d+(?:[.,]\\d{2})?\\s*${euro})[\x22\x27\x60]`,
  'iu'
);
const listedPrice =
  /(?:€|EUR|euros?|евра|евро)\s*(?:0|15|20|35|95)(?:[.,]0{2})?(?!\d|[.,]\d)|(?<![\d.,])(?:0|15|20|35|95)(?:[.,]0{2})?\s*(?:€|EUR|euros?|евра|евро)(?!\p{L})/iu;
const planPriceField =
  /\b(?:annualPriceCents|monthlyPriceCents|planPriceCents)["']?\s*[:=]\s*["']?\d/u;

describe('public membership prices', () => {
  it('holds the approved yearly amounts, choices and limits in display order', () => {
    expect(
      PUBLIC_PLAN_ORDER.map(id => {
        const { annualPriceCents, limit, choice } = PUBLIC_PLANS[id];
        return [id, annualPriceCents, limit, choice];
      })
    ).toEqual([
      ['free', 0, null, 'free-start'],
      ['standard', 2000, null, 'checkout'],
      ['family', 3500, 5, 'checkout'],
      ['business', 9500, 10, 'business-request'],
    ]);
  });

  it('keeps plan prices out of production components and copy', () => {
    const matches = ['app', 'components', 'messages'].flatMap(directory => {
      const root = join(sources, directory);
      return readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter(file => /\.(tsx?|json)$/.test(file) && !/(?:\.test[.-]|__tests__\/)/.test(file))
        .flatMap(file => {
          const source = readFileSync(join(root, file), 'utf8');
          return source.split('\n').flatMap((line, index) => {
            const isPricingCopy = file.endsWith('/pricing.json');
            const amount = isPricingCopy && /"(?:price|monthlyPrice)"\s*:\s*"?\d/u.test(line);
            return amount ||
              annualPrice.test(line) ||
              quotedPrice.test(line) ||
              listedPrice.test(line) ||
              planPriceField.test(line)
              ? [`${directory}/${file}:${index + 1}`]
              : [];
          });
        });
    });
    expect(matches).toEqual([]);
  });
});

describe('checkout quote handoff contract', () => {
  it.each([
    { totalMinorUnits: 12000, currency: 'EUR' },
    { totalMinorUnits: 2000, currency: 'MKD' },
    null,
  ])('refuses %j with the existing checkout error', quote => {
    const continueToPayment = vi.fn();
    const result = checkPublicPlanCheckoutQuote('standard', quote);
    if (result.ok) continueToPayment(result.quote);

    expect(continueToPayment).not.toHaveBeenCalled();
    expect(result.ok ? null : sq.pricing[result.errorKey]).toBe(
      'Pagesa nuk mund të hapet tani. Provoni përsëri më vonë.'
    );
  });

  it('returns the amount supplied by checkout when it matches the public price', () => {
    const quote = { totalMinorUnits: 3500, currency: 'EUR' };
    expect(checkPublicPlanCheckoutQuote('family', quote)).toEqual({ ok: true, quote });
  });
});
