import { isCurrencyCode } from '@/lib/utils/currency';
import { toIntlLocaleTag } from '@/lib/utils/intl-locale';

/** An unfinished or stored invalid code must not break the page: the plain number stands in. */
export function formatRewardCents(cents: number, currency: string, locale: string): string {
  const amount = cents / 100;
  if (!isCurrencyCode(currency)) return `${amount.toFixed(2)} ${currency}`.trim();
  return new Intl.NumberFormat(toIntlLocaleTag(locale), { style: 'currency', currency }).format(
    amount
  );
}
