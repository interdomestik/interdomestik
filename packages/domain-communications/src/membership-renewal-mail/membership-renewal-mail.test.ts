import { describe, expect, it } from 'vitest';

import { renderMembershipRenewalMail } from './index';

const LOCALES = ['sq', 'mk', 'en', 'de', 'sr'] as const;
const INPUT = {
  endDate: '31/12/2026',
  renewUrl: 'https://example.test/en/member/membership',
  supportEmail: 'support@example.test',
};

describe('renderMembershipRenewalMail', () => {
  it.each(LOCALES)('%s names the end date, the renewal link and the support address', locale => {
    const mail = renderMembershipRenewalMail({ ...INPUT, locale });
    for (const part of [mail.subject, mail.html, mail.text]) expect(part.trim()).not.toBe('');
    expect(mail.subject).toContain(INPUT.endDate);
    expect(mail.text).toContain(INPUT.endDate);
    expect(mail.text).toContain(INPUT.renewUrl);
    expect(mail.text).toContain(INPUT.supportEmail);
    expect(mail.html).toContain(`<html lang="${locale}">`);
    expect(mail.html).toContain(`href="${INPUT.renewUrl}"`);
    expect(mail.text).not.toMatch(/(?:^|>)[^<>]*<[^>]+>/);
  });

  it('is written in Macedonian for a mk member', () => {
    const mail = renderMembershipRenewalMail({ ...INPUT, locale: 'mk' });
    const english = renderMembershipRenewalMail({ ...INPUT, locale: 'en' });
    expect(mail.subject).toMatch(/[Ѐ-ӿ]/);
    expect(mail.subject).not.toBe(english.subject);
    expect(mail.text).not.toContain('does not renew automatically');
  });

  it('keeps Serbian in Latin script, like the other sponsor copy', () => {
    expect(renderMembershipRenewalMail({ ...INPUT, locale: 'sr' }).text).not.toMatch(/[Ѐ-ӿ]/);
  });

  it('says renewal is not automatic and carries no marketing language', () => {
    const english = renderMembershipRenewalMail({ ...INPUT, locale: 'en' }).text;
    expect(english).toContain('does not renew automatically');
    expect(english).not.toMatch(/offer|discount|newsletter|unsubscribe/i);
  });

  it('escapes the interpolated values in html', () => {
    const value = '<script>&"\'';
    const mail = renderMembershipRenewalMail({ ...INPUT, locale: 'en', endDate: value });
    expect(mail.html).not.toContain(value);
    expect(mail.html).toContain('&lt;script&gt;&amp;&quot;&#39;');
  });
});
