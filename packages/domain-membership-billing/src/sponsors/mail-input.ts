import { joinUrl } from '@interdomestik/domain-communications/email/templates';
import { lastCoveredDay } from '../port/calendar';
import type { PreparedMail } from './mail-preparation';
import type { SponsorMailDeps } from './mail-sender';
import { optOutToken } from './roster-crypto';

type SponsorMailLocale = 'sq' | 'en' | 'mk' | 'sr' | 'de';

type CommonInput = {
  locale: SponsorMailLocale;
  firstName: string | null;
  supportEmail: string;
};

type CompanyInput = { companyName: string };

export type SponsorMailInput = CommonInput &
  (
    | (CompanyInput & {
        kind: 'sponsor_notice';
        entityName: string;
        startDate: string;
        termEnd: string;
        optOutUrl: string;
        loginUrl: string;
      })
    | (CompanyInput & { kind: 'handover_pending' })
    | (CompanyInput & { kind: 'handover_confirmed'; startDate: string })
    | (CompanyInput & { kind: 'foreign_account' })
    | (CompanyInput & { kind: 'not_eligible' })
    | (CompanyInput & { kind: 'renewal_notice'; termEnd: string })
    | { kind: 'membership_end_offer'; offerUrl: string }
    | (CompanyInput & { kind: 'opt_out_confirmation' })
  );

function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

/** The last covered day, as every screen names it: the stored end is the instant after it. */
function endDate(end: Date, deps: SponsorMailDeps): string {
  return deps.formatDate(new Date(`${lastCoveredDay(end)}T12:00:00.000Z`));
}

export function sponsorMailInput(mail: PreparedMail, deps: SponsorMailDeps): SponsorMailInput {
  const common = {
    locale: deps.locale,
    firstName: mail.firstName,
    supportEmail: deps.supportEmail,
    companyName: mail.companyName,
  };
  const base = trimTrailingSlashes(deps.appUrl);
  // Every page lives under a language; an address without it is a 404.
  const pageUrl = (path: string): string => joinUrl(base, `/${deps.locale}/${path}`);
  switch (mail.kind) {
    case 'sponsor_notice':
      if (!mail.entryId || !mail.start || !mail.end) throw new Error('mail_facts_missing');
      return {
        ...common,
        kind: mail.kind,
        entityName: mail.entityName,
        startDate: deps.formatDate(mail.start),
        termEnd: endDate(mail.end, deps),
        loginUrl: pageUrl('login'),
        optOutUrl: pageUrl(`sponsor/opt-out/${optOutToken(deps.secret, mail.entryId)}`),
      };
    case 'handover_confirmed':
      if (!mail.start) throw new Error('mail_facts_missing');
      return { ...common, kind: mail.kind, startDate: deps.formatDate(mail.start) };
    case 'renewal_notice':
      if (!mail.end) throw new Error('mail_facts_missing');
      return { ...common, kind: mail.kind, termEnd: endDate(mail.end, deps) };
    case 'membership_end_offer':
      return { ...common, kind: mail.kind, offerUrl: pageUrl('pricing') };
    case 'activation':
      throw new Error('activation_requires_auth_helper');
    default:
      return { ...common, kind: mail.kind };
  }
}

/** The texts, dates and links of one mail follow the language of its recipient. */
export function inRecipientLanguage(mail: PreparedMail, deps: SponsorMailDeps): SponsorMailDeps {
  const { locale } = mail;
  return { ...deps, locale, formatDate: date => deps.formatDate(date, locale) };
}
