import type { EmailTemplate } from '../email/templates/types';
import { renderMailContent } from '../sponsor-mail/render';
import type { SponsorMailLocale } from '../sponsor-mail/types';
import { RENEWAL_COPY } from './copy';

export type MembershipRenewalMailInput = {
  locale: SponsorMailLocale;
  /** The member's end date, already formatted for the recipient's locale. */
  endDate: string;
  renewUrl: string;
  supportEmail: string;
};

/** The renewal notice (WP-14): a service message with the last covered day and how to renew. */
export function renderMembershipRenewalMail(input: MembershipRenewalMailInput): EmailTemplate {
  const copy = RENEWAL_COPY[input.locale];
  return renderMailContent(
    { locale: input.locale, firstName: null, supportEmail: input.supportEmail },
    copy,
    copy.message({ endDate: input.endDate, renewUrl: input.renewUrl })
  );
}
