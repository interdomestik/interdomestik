import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import type { EligiblePeriod } from '@interdomestik/domain-membership-billing/expiry-deliveries';
import { renderExpiryNotice } from './expiry-notice-render';

const period: EligiblePeriod = {
  periodId: 'internal-period-fixture',
  memberId: 'internal-member-fixture',
  kind: 'individual',
  startsOn: '2026-03-01',
  endsBefore: '2027-03-29',
};

describe('renderExpiryNotice', () => {
  it.each(LOCALES)('renders a %s notice', locale => {
    const notice = renderExpiryNotice(period, { locale, firstName: 'Mira' });
    expect(notice).toMatchSnapshot();
    expect(notice.html).toContain(`<html lang="${locale}">`);
    expect(notice.text).not.toContain(period.periodId);
    expect(notice.text).not.toContain(period.memberId);
  });

  it('renders the last covered day at a civil month boundary', () => {
    const notice = renderExpiryNotice(
      { ...period, startsOn: '2027-02-14', endsBefore: '2027-04-01' },
      { locale: 'en' }
    );
    expect(notice.text).toContain('March 31, 2027');
    expect(notice.text).not.toContain('April 1, 2027');
  });

  it('escapes all HTML text metacharacters and preserves the plain-text name', () => {
    const firstName = `<Mira> & "Q" 'S'`;
    const notice = renderExpiryNotice(period, { locale: 'en', firstName });
    expect(notice.html).toContain('&lt;Mira&gt; &amp; &quot;Q&quot; &#39;S&#39;');
    expect(notice.html).not.toContain(firstName);
    expect(notice.text).toContain(firstName);
  });

  it('routes company renewal to the company contact and imported renewal to membership', () => {
    const company = renderExpiryNotice({ ...period, kind: 'company' }, { locale: 'en' });
    const imported = renderExpiryNotice({ ...period, kind: 'imported' }, { locale: 'en' });
    expect(company.text).toContain('membership contact at your company');
    expect(imported.text).toContain('open Membership');
  });

  it('rejects an impossible civil date instead of rendering a different day', () => {
    expect(() =>
      renderExpiryNotice({ ...period, endsBefore: '2027-02-31' }, { locale: 'en' })
    ).toThrow(RangeError);
  });
});
