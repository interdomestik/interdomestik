import type { AppLocale } from '@/i18n/locales';
import { formatPilotLongDate } from '@/lib/utils/date';
import de from '@/messages/de/membership.json';
import en from '@/messages/en/membership.json';
import mk from '@/messages/mk/membership.json';
import sq from '@/messages/sq/membership.json';
import sr from '@/messages/sr/membership.json';
import type { EligiblePeriod } from '@interdomestik/domain-membership-billing/expiry-deliveries';

const copy = {
  sq: sq.membership.expiryNotice,
  en: en.membership.expiryNotice,
  sr: sr.membership.expiryNotice,
  mk: mk.membership.expiryNotice,
  de: de.membership.expiryNotice,
} satisfies Record<AppLocale, typeof en.membership.expiryNotice>;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function lastCoverageDay(endsBefore: string, locale: AppLocale): string {
  // Noon UTC represents this calendar day in the pilot zone across DST changes.
  const date = new Date(`${endsBefore}T12:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(endsBefore) ||
    endsBefore.startsWith('0000') ||
    endsBefore === '0001-01-01' ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== endsBefore
  ) {
    throw new RangeError('Expected an exclusive civil end date with a prior covered day');
  }
  date.setUTCDate(date.getUTCDate() - 1);
  return formatPilotLongDate(date, locale);
}

export function renderExpiryNotice(
  period: EligiblePeriod,
  { locale, firstName }: Readonly<{ locale: AppLocale; firstName?: string }>
): Readonly<{ subject: string; text: string; html: string }> {
  const message = copy[locale];
  const recipient = firstName ? ` ${firstName}` : '';
  const greeting = `${message.greeting}${recipient},`;
  const lastDay = `${message.lastDay}: ${lastCoverageDay(period.endsBefore, locale)}`;
  const renewal = period.kind === 'company' ? message.companyRenew : message.renew;
  const paragraphs = [greeting, lastDay, renewal];
  const htmlParagraphs = paragraphs
    .map(paragraph => `<p>${escapeHtml(paragraph)}</p>`)
    .join('\n      ');
  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
  <head><meta charset="utf-8" /></head>
  <body>
    <main>
      <h1>${escapeHtml(message.subject)}</h1>
      ${htmlParagraphs}
    </main>
  </body>
</html>`;

  return { subject: message.subject, text: [message.subject, ...paragraphs].join('\n\n'), html };
}
