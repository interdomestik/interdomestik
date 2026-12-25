import { describe, expect, it } from 'vitest';
import { formatRewardCents, formatRewardPercent } from './_reward-amount';

describe('reward amounts', () => {
  it.each([
    ['en', '€7.50'],
    ['sq', '7,50\u00a0€'],
    ['mk', '7,50\u00a0€'],
  ])('shows cents as money in %s', (locale, shown) => {
    expect(formatRewardCents(750, 'EUR', locale)).toBe(shown);
  });

  it.each(['', 'M', 'A1!'])('shows the plain number beside the unfinished code "%s"', code => {
    expect(formatRewardCents(750, code, 'en')).toBe(`7.50 ${code}`.trim());
  });

  it.each([
    ['en', '5.25%'],
    ['sq', '5,25%'],
  ])('shows basis points as a percentage in %s', (locale, shown) => {
    expect(formatRewardPercent(525, locale).replace(/\s/gu, '')).toBe(shown);
  });
});
