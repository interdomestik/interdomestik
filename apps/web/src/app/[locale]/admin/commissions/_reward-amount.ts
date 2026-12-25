import { formatClaimAmount } from '@/lib/utils/currency';
import { formatNumber } from '@/lib/utils/number';

const TWO_DIGITS = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

/** An unfinished or stored invalid code must not break the page: the plain number stands in. */
export function formatRewardCents(cents: number, currency: string, locale: string): string {
  const amount = cents / 100;
  return (
    formatClaimAmount(String(amount), currency, locale) ??
    `${formatNumber(amount, locale, TWO_DIGITS) ?? ''} ${currency}`.trim()
  );
}

/** Basis points as a percentage: 500 is 5 %. */
export function formatRewardPercent(basisPoints: number, locale: string): string {
  return formatNumber(basisPoints / 10_000, locale, { style: 'percent', ...TWO_DIGITS }) ?? '';
}
