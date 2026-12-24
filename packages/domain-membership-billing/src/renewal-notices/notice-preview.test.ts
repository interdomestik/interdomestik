import { renderMembershipRenewalMail } from '@interdomestik/domain-communications/membership-renewal-mail';
import { describe, expect, it } from 'vitest';

import { skopjeDate, skopjeDayStart } from '../port/calendar';
import { MEMBERSHIP_YEAR_EXAMPLES } from '../testing/calendar-examples';
import { planMembershipRenewalNotices } from './plan';

/** The preview of a notice: the plan and the mail it leads to. Nothing is queued or sent. */
function preview(end: string, onDay: string, locale: 'sq' | 'mk' | 'en' | 'de' | 'sr') {
  const [planned] = planMembershipRenewalNotices(
    'tenant-a',
    [
      {
        id: 'sub-1',
        tenantId: 'tenant-a',
        userId: 'member-1',
        status: 'active',
        provider: 'cash',
        currentPeriodEnd: new Date(end),
        cancelAtPeriodEnd: false,
        canceledAt: null,
      },
    ],
    new Date(skopjeDayStart(onDay).getTime() + 9 * 3_600_000)
  );
  return renderMembershipRenewalMail({
    locale,
    // As the job does: noon UTC stands for the civil day, whatever the clock change.
    endDate: skopjeDate(new Date(`${planned.periodEnd}T12:00:00.000Z`)),
    renewUrl: 'https://example.test/member/membership',
    supportEmail: 'support@example.test',
  });
}

describe('notice preview', () => {
  describe.each(['sq', 'mk', 'en', 'de', 'sr'] as const)('in %s', locale => {
    it.each(MEMBERSHIP_YEAR_EXAMPLES)(
      'names the last covered day in subject, text and html: $name',
      ({ end, lastDay, noticeDay }) => {
        const mail = preview(end, noticeDay, locale);
        for (const part of [mail.subject, mail.text, mail.html]) expect(part).toContain(lastDay);
      }
    );
  });
});
