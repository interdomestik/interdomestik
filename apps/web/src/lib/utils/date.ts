/** Shared presentation zone for the KS/MK pilot; never use the host's local zone. */
export const PILOT_TIME_ZONE = 'Europe/Skopje';

type DateValue = Date | string | null | undefined;

export function resolveDateLocale(locale: string): string {
  const locales: Record<string, string> = {
    en: 'en-US',
    sq: 'sq-AL',
    de: 'de-DE',
    sr: 'sr-Latn-RS',
    mk: 'mk-MK',
  };
  return locales[locale] ?? locale;
}

function parseDate(value: DateValue): Date | null {
  if (!value) return null;
  // A timestamp without an offset must not acquire the server/browser host zone.
  const normalized =
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value)
      ? `${value}Z`
      : value;
  const date = normalized instanceof Date ? normalized : new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

const pilotDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: PILOT_TIME_ZONE,
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function dateParts(date: Date): Record<string, string> {
  return Object.fromEntries(
    pilotDateFormatter.formatToParts(date).map(part => [part.type, part.value])
  );
}

export function formatPilotDate(value: DateValue, locale: string, fallback: string): string {
  const date = parseDate(value);
  if (!date) return fallback;
  const { day, month, year } = dateParts(date);
  return formatCalendarDate(day, month, year, locale);
}

function formatCalendarDate(day: string, month: string, year: string, locale: string): string {
  return locale === 'en' ? `${month}/${day}/${year}` : `${day}.${month}.${year}`;
}

/** Numeric date in the locale's usual format and the shared pilot zone. */
export function formatPilotLocalizedDate(
  value: DateValue,
  locale: string,
  fallback: string
): string {
  const date = parseDate(value);
  return date ? date.toLocaleDateString(locale, { timeZone: PILOT_TIME_ZONE }) : fallback;
}

export function formatPilotDateTime(value: DateValue, locale: string, fallback: string): string {
  const date = parseDate(value);
  if (!date) return fallback;
  const { hour, minute } = dateParts(date);
  return `${formatPilotDate(date, locale, fallback)} ${hour}:${minute}`;
}

export function formatPilotDateTimeWithUtc(
  value: DateValue,
  locale: string,
  fallback: string,
  utcPrecision: 'minute' | 'exact' = 'minute'
): string {
  const date = parseDate(value);
  if (!date) return fallback;
  const local = formatPilotDateTime(date, locale, fallback);
  const [utcDay, utcClock] = date.toISOString().split('T');
  let utcTime = utcClock.slice(0, 5);
  if (utcPrecision === 'exact') {
    if (date.getUTCMilliseconds()) utcTime = utcClock.slice(0, -1);
    else if (date.getUTCSeconds()) utcTime = utcClock.slice(0, 8);
  }
  if (utcDay === pilotDateKey(date)) return `${local} (${utcTime} UTC)`;
  const utcDate = formatCalendarDate(
    utcDay.slice(-2),
    utcDay.slice(-5, -3),
    utcDay.slice(0, -6),
    locale
  );
  return `${local} (${utcDate} ${utcTime} UTC)`;
}

/** Locale-specific medium date and short time for server-rendered displays with full ICU. */
export function formatPilotLocalizedDateTime(value: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: PILOT_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(value);
}

/** The ISO instant for a `<time dateTime>`, read by the same rule as the formatters; else undefined. */
export function toPilotDateTimeAttribute(value: DateValue): string | undefined {
  return parseDate(value)?.toISOString();
}

/**
 * Long date with weekday ("e premte, 13 nëntor 2026") for server-rendered pages, where the runtime
 * has full ICU data; sr resolves to Latin script.
 */
export function formatPilotLongDate(value: Date, locale: string): string {
  return value.toLocaleDateString(resolveDateLocale(locale), {
    timeZone: PILOT_TIME_ZONE,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** 24-hour "HH:mm" in the pilot zone. */
export function formatPilotTime(value: DateValue, fallback: string): string {
  const date = parseDate(value);
  if (!date) return fallback;
  const { hour, minute } = dateParts(date);
  return `${hour}:${minute}`;
}

/** Calendar day "yyyy-MM-dd" in the pilot zone, for grouping items by the day users see. */
export function pilotDateKey(value: DateValue): string {
  const date = parseDate(value);
  if (!date) return '';
  const { day, month, year } = dateParts(date);
  return `${year}-${month}-${day}`;
}

export function formatDate(value: DateValue, fallback: string): string {
  return formatPilotDate(value, 'en', fallback);
}
