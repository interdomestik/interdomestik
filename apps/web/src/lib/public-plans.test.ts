import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { LOCALES } from '@/i18n/locales';
import sq from '@/messages/sq/pricing.json';
import { checkPublicPlanCheckoutQuote, PUBLIC_PLANS, PUBLIC_PLAN_ORDER } from './public-plans';

const sources = join(__dirname, '..');
const faqFiles = LOCALES.map(locale => join(locale, 'faq.json'));
const euro = '(?:€|EUR|euros?|евра|евро)';
const euroAmount = '(\\d+(?:[.,]\\d+)?)';
const annualPeriod =
  '(?:\\s*/\\s*(?:year|yr|vit|Jahr|год(?:ишно)?|god(?:išnje)?)|\\s+(?:per year|a year|annually|në vit|годишно|pro Jahr|godišnje))';
const annualPrice = new RegExp(
  `(?:${euro}\\s*${euroAmount}|${euroAmount}\\s*${euro})${annualPeriod}`,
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

  it.each(faqFiles)('matches the annual standard price in %s', file => {
    const { faq }: { faq: { questions: { answer: string }[] } } = JSON.parse(
      readFileSync(join(sources, 'messages', file), 'utf8')
    );
    const amounts = faq.questions.flatMap(({ answer }) =>
      Array.from(
        answer.matchAll(new RegExp(annualPrice, 'giu')),
        ([, prefixAmount, suffixAmount]) => Number((prefixAmount ?? suffixAmount).replace(',', '.'))
      )
    );
    expect(amounts).toEqual([PUBLIC_PLANS.standard.annualPriceCents / 100]);
  });

  it('keeps literal plan prices out of production components and other copy', () => {
    const matches = ['app', 'components', 'messages'].flatMap(directory => {
      const root = join(sources, directory);
      return readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter(file => /\.(tsx?|json)$/.test(file) && !/(?:\.test[.-]|__tests__\/)/.test(file))
        .filter(file => directory !== 'messages' || !faqFiles.includes(file))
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
