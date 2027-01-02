import { describe, expect, it } from 'vitest';
import { formatClaimAmount, formatEuro, formatMinorCurrency } from './currency';

describe('formatClaimAmount', () => {
  it('formats a positive EUR amount with the given locale', () => {
    expect(formatClaimAmount('1200.00', 'EUR', 'en')).toBe(
      new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(1200)
    );
  });

  it('formats an MKD amount distinctly from EUR', () => {
    const result = formatClaimAmount('2500.5', 'MKD', 'en');
    expect(result).toBe(
      new Intl.NumberFormat('en', { style: 'currency', currency: 'MKD' }).format(2500.5)
    );
    expect(result).not.toContain('\u20ac');
  });

  it('retains a zero amount instead of treating it as absent', () => {
    expect(formatClaimAmount('0.00', 'EUR', 'en')).toBe(
      new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(0)
    );
  });

  it('returns null for a null amount', () => {
    expect(formatClaimAmount(null, 'EUR', 'en')).toBeNull();
  });

  it('returns null for an empty amount string', () => {
    expect(formatClaimAmount('', 'EUR', 'en')).toBeNull();
  });

  it('returns null instead of NaN for a non-numeric amount', () => {
    expect(formatClaimAmount('not-a-number', 'EUR', 'en')).toBeNull();
  });

  it.each([null, '', 'NOT_A_CODE', '123'])(
    'returns null for absent or malformed currency %s',
    currency => {
      expect(formatClaimAmount('900', currency, 'en')).toBeNull();
    }
  );

  it.each(['0x10', '1e3', '1200junk', 'Infinity'])('rejects non-decimal amount %s', amount => {
    expect(formatClaimAmount(amount, 'EUR', 'en')).toBeNull();
  });

  it.each(['en', 'sq', 'mk', 'sr', 'de'])('uses the current supported locale %s', locale => {
    expect(formatClaimAmount('1200.50', 'EUR', locale)).toBe(
      locale === 'en' ? '€1,200.50' : '1.200,50\u00a0€'
    );
  });
});

describe('formatEuro', () => {
  it.each([
    ['sq', '50,00 €'],
    ['sr', '50,00 €'],
    ['de', '50,00 €'],
    ['en', '€50.00'],
  ])('formats %s euro amounts in the app number style', (locale, expected) => {
    expect(formatEuro(50, locale).replaceAll('\u00a0', ' ')).toBe(expected);
  });

  it('supports whole-euro totals', () => {
    expect(formatEuro(1200, 'sq', 0).replaceAll('\u00a0', ' ')).toBe('1.200 €');
  });
});

describe('formatMinorCurrency', () => {
  it.each([
    ['sq', 12_000n, 'EUR', '120,00 €'],
    ['mk', 615_000n, 'MKD', '6.150,00 MKD'],
    ['sr', -5n, 'EUR', '-0,05 €'],
    ['en', 12_000n, 'EUR', '€120.00'],
    ['de', 900_719_925_474_099_301n, 'EUR', '9.007.199.254.740.993,01 €'],
  ])('shows a stored amount to %s in the style of formatEuro', (locale, minor, code, expected) => {
    expect(formatMinorCurrency(minor, code, locale).replaceAll('\u00a0', ' ')).toBe(expected);
  });
});
