import { recipientLocales, type RecipientLocale } from '../../recipient-locales';
import { buildEmailTemplate, DEFAULT_APP_URL, joinUrl } from './base';

type Copy = {
  title: string;
  intro: (leadName: string) => string;
  status: string;
  rejected: string;
  needs_info: string;
  amount: string;
  note: string;
  cta: string;
};

const COPY: Record<RecipientLocale, Copy> = {
  en: {
    title: 'Payment Verification Update',
    intro: name => `The cash payment verification for ${name} has been updated.`,
    status: 'Status',
    rejected: 'Rejected',
    needs_info: 'Needs Information',
    amount: 'Amount',
    note: 'Note',
    cta: 'View in Dashboard',
  },
  sq: {
    title: 'Përditësim i verifikimit të pagesës',
    intro: name => `Verifikimi i pagesës me para në dorë për ${name} është përditësuar.`,
    status: 'Statusi',
    rejected: 'E refuzuar',
    needs_info: 'Nevojiten të dhëna',
    amount: 'Shuma',
    note: 'Shënim',
    cta: 'Shiko në panel',
  },
  mk: {
    title: 'Ажурирање за проверката на уплатата',
    intro: name => `Проверката на уплатата во готово за ${name} е ажурирана.`,
    status: 'Статус',
    rejected: 'Одбиена',
    needs_info: 'Потребни се информации',
    amount: 'Износ',
    note: 'Белешка',
    cta: 'Отворете го панелот',
  },
  sr: {
    title: 'Ažuriranje provere uplate',
    intro: name => `Provera gotovinske uplate za ${name} je ažurirana.`,
    status: 'Status',
    rejected: 'Odbijena',
    needs_info: 'Potrebne su informacije',
    amount: 'Iznos',
    note: 'Napomena',
    cta: 'Otvorite tablu',
  },
  de: {
    title: 'Aktualisierung zur Zahlungsprüfung',
    intro: name => `Die Prüfung der Barzahlung für ${name} wurde aktualisiert.`,
    status: 'Status',
    rejected: 'Abgelehnt',
    needs_info: 'Angaben erforderlich',
    amount: 'Betrag',
    note: 'Notiz',
    cta: 'Im Dashboard ansehen',
  },
};

/** The cash-verification outcome, sent to the agent who recorded the payment. */
export function renderPaymentVerificationEmail(props: {
  locale?: string;
  leadName: string;
  status: string; // 'needs_info' | 'rejected'
  note?: string;
  amount: number;
  currency: string;
  link: string;
}) {
  const locale = recipientLocales.find(known => known === props.locale) ?? 'en';
  const copy = COPY[locale];
  const status = props.status === 'needs_info' ? copy.needs_info : copy.rejected;
  const amount = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: props.currency,
  }).format(props.amount / 100);
  return buildEmailTemplate({
    title: `${copy.title}: ${status}`,
    intro: copy.intro(props.leadName),
    details: [
      `${copy.status}: ${status}`,
      `${copy.amount}: ${amount}`,
      ...(props.note ? [`${copy.note}: ${props.note}`] : []),
    ],
    ctaLabel: copy.cta,
    // A dashboard path is relative in the app; a mail needs the whole address.
    ctaUrl: URL.canParse(props.link) ? props.link : joinUrl(DEFAULT_APP_URL, props.link),
    locale,
  });
}
