import type { SponsorMailContent, SponsorMailLocale } from '../sponsor-mail/types';

export type RenewalCopyInput = { endDate: string; renewUrl: string };

export type RenewalCopy = {
  greeting: string;
  supportLabel: string;
  message: (input: RenewalCopyInput) => SponsorMailContent;
};

/**
 * OWNER-PENDING wording (WP-14): a service message about an ending, prepaid membership. It says
 * what ends and when, that renewal is not automatic, and how to renew. It carries no marketing.
 */
export const RENEWAL_COPY: Record<SponsorMailLocale, RenewalCopy> = {
  sq: {
    greeting: 'Përshëndetje',
    supportLabel: 'Kontakt',
    message: ({ endDate, renewUrl }) => ({
      subject: `Anëtarësia juaj Interdomestik mbaron më ${endDate}`,
      paragraphs: [
        `Anëtarësia juaj Interdomestik mbaron më ${endDate}. Ajo nuk rinovohet automatikisht.`,
        'Për ta vazhduar mbulimin, rinovojeni para kësaj date. Hyni në faqen e anëtarësisë ose kontaktoni zyrën tonë dhe do t’ju ndihmojmë.',
      ],
      links: [{ label: 'Hap anëtarësinë', url: renewUrl }],
    }),
  },
  en: {
    greeting: 'Hello',
    supportLabel: 'Contact',
    message: ({ endDate, renewUrl }) => ({
      subject: `Your Interdomestik membership ends on ${endDate}`,
      paragraphs: [
        `Your Interdomestik membership ends on ${endDate}. It does not renew automatically.`,
        'To keep your cover, renew before that date. Sign in to your membership page, or contact our office and we will help you.',
      ],
      links: [{ label: 'Open your membership', url: renewUrl }],
    }),
  },
  mk: {
    greeting: 'Здраво',
    supportLabel: 'Контакт',
    message: ({ endDate, renewUrl }) => ({
      subject: `Вашето членство во Interdomestik истекува на ${endDate}`,
      paragraphs: [
        `Вашето членство во Interdomestik истекува на ${endDate}. Не се обновува автоматски.`,
        'За да го задржите покритието, обновете го пред тој датум. Најавете се на страницата на членството или контактирајте ја нашата канцеларија и ќе ви помогнеме.',
      ],
      links: [{ label: 'Отвори го членството', url: renewUrl }],
    }),
  },
  sr: {
    greeting: 'Zdravo',
    supportLabel: 'Kontakt',
    message: ({ endDate, renewUrl }) => ({
      subject: `Vaše članstvo u Interdomestiku ističe ${endDate}`,
      paragraphs: [
        `Vaše članstvo u Interdomestiku ističe ${endDate}. Ne obnavlja se automatski.`,
        'Da biste zadržali pokriće, obnovite ga pre tog datuma. Prijavite se na stranicu članstva ili kontaktirajte našu kancelariju i pomoći ćemo vam.',
      ],
      links: [{ label: 'Otvori članstvo', url: renewUrl }],
    }),
  },
  de: {
    greeting: 'Guten Tag',
    supportLabel: 'Kontakt',
    message: ({ endDate, renewUrl }) => ({
      subject: `Ihre Interdomestik-Mitgliedschaft endet am ${endDate}`,
      paragraphs: [
        `Ihre Interdomestik-Mitgliedschaft endet am ${endDate}. Sie verlängert sich nicht automatisch.`,
        'Um Ihren Schutz zu behalten, verlängern Sie sie vor diesem Datum. Melden Sie sich auf Ihrer Mitgliedschaftsseite an oder wenden Sie sich an unser Büro; wir helfen Ihnen gern.',
      ],
      links: [{ label: 'Mitgliedschaft öffnen', url: renewUrl }],
    }),
  },
};
