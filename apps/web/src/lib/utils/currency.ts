export function formatClaimAmount(
  amount: string | null | undefined,
  currency: string | null | undefined,
  locale: string
): string | null {
  if (typeof amount !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(amount.trim())) return null;
  if (typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency.trim())) return null;
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  try {
    return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'de-DE', {
      style: 'currency',
      currency: currency.trim().toUpperCase(),
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return null;
  }
}

/** A real ISO 4217 code in capitals; three letters alone can still break `Intl`-based lists. */
export function isCurrencyCode(code: string): boolean {
  return /^[A-Z]{3}$/.test(code) && Intl.supportedValuesOf('currency').includes(code);
}

/** Euro amount in the app's number style: en "€1,200.00", every other locale "1.200,00 €". */
export function formatEuro(value: number, locale: string, fractionDigits = 2): string {
  return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'de-DE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * An amount stored in hundredths, in the number style of `formatEuro`: every other locale
 * "6.150,00 MKD". It is never rounded through a JS number.
 */
export function formatMinorCurrency(minor: bigint, currency: string, locale: string): string {
  const language = locale === 'en' ? 'en-US' : 'de-DE';
  const whole = minor / 100n;
  const remainder = minor % 100n;
  const fraction = new Intl.NumberFormat(language, {
    minimumIntegerDigits: 2,
    useGrouping: false,
  }).format(remainder < 0n ? -remainder : remainder);
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(whole === 0n && minor < 0n ? -0 : whole)
    .map(part => (part.type === 'fraction' ? fraction : part.value))
    .join('');
}
