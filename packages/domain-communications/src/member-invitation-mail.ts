import type { EmailTemplate } from './email/templates/types';
import { renderMailContent } from './sponsor-mail/render';
import type { SponsorMailContent } from './sponsor-mail/types';

export type MemberInvitationLocale = 'sq' | 'mk';

export type MemberInvitationMailInput = {
  locale: MemberInvitationLocale;
  /** The member's name: the only member data in this mail. */
  name: string | null;
  /** The single-use activation link, used as given. */
  activationUrl: string;
  /** When the link stops working, already formatted for the locale in Skopje time. */
  linkValidUntil: string;
  privacyUrl: string;
  supportEmail: string;
};

/** The limit travels with the mail, so no caller can forget it: the sender enforces it. */
export type MemberInvitationMail = EmailTemplate & { recipientLimit: 'pilot_test' };

type InvitationCopy = {
  greeting: string;
  supportLabel: string;
  message: (input: MemberInvitationMailInput) => SponsorMailContent;
};

/**
 * DRAFT FOR THE LAWYER, not approved legal text: section 4.1 of the legal drafts, version 0.2 of
 * 22 December 2026. The draft's paid-until date, company and named data source are left out: the
 * mail holds no member data beyond the name and promises neither cover nor payment.
 */
const INVITATION_COPY: Record<MemberInvitationLocale, InvitationCopy> = {
  sq: {
    greeting: 'I nderuar/E nderuar',
    supportLabel: 'Kontakt',
    message: input => ({
      subject: 'Aktivizoni llogarinë tuaj të anëtarit',
      paragraphs: [
        'ju ftojmë ta aktivizoni llogarinë tuaj në Interdomestik për anëtarësinë që keni tashmë.',
        `Lidhja vlen deri më ${input.linkValidUntil}, jo më shumë se shtatë ditë, dhe përdoret vetëm një herë. Nuk ju kërkojmë pagesë dhe nuk do t’ju kërkojmë kurrë fjalëkalimin me email ose telefon. Gjatë aktivizimit do të lexoni kushtet dhe njoftimin e privatësisë.`,
        `Nëse nuk e njihni këtë anëtarësi, mos e hapni lidhjen dhe na shkruani në ${input.supportEmail}. Njoftimi i privatësisë tregon nga i marrim të dhënat tuaja.`,
      ],
      links: [
        { label: 'Aktivizoni llogarinë', url: input.activationUrl },
        { label: 'Njoftimi i privatësisë', url: input.privacyUrl },
      ],
    }),
  },
  mk: {
    greeting: 'Почитуван/а',
    supportLabel: 'Контакт',
    message: input => ({
      subject: 'Активирајте ја вашата членска сметка',
      paragraphs: [
        'ве покануваме да ја активирате вашата сметка во Интердоместик за членството што веќе го имате.',
        `Врската важи до ${input.linkValidUntil}, најмногу седум дена, и може да се употреби само еднаш. Не бараме плаќање и никогаш нема да ви ја побараме лозинката по е-пошта или телефон. При активирањето ќе ги прочитате условите и известувањето за приватност.`,
        `Ако не ви е познато ова членство, не отворајте ја врската и пишете ни на ${input.supportEmail}. Известувањето за приватност покажува од каде ги добиваме вашите податоци.`,
      ],
      links: [
        { label: 'Активирајте ја сметката', url: input.activationUrl },
        { label: 'Известување за приватност', url: input.privacyUrl },
      ],
    }),
  },
};

/** Renders the invitation to activate a member account. Pure: it reads nothing, sends nothing. */
export function renderMemberInvitationMail(input: MemberInvitationMailInput): MemberInvitationMail {
  const copy = INVITATION_COPY[input.locale];
  // A line break in a name must not start a paragraph of its own in the plain-text part.
  const firstName = input.name?.replace(/\s+/g, ' ').trim() || null;
  return {
    ...renderMailContent(
      { locale: input.locale, firstName, supportEmail: input.supportEmail },
      copy,
      copy.message(input)
    ),
    recipientLimit: 'pilot_test',
  };
}
