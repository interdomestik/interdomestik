import { describe, expect, it } from 'vitest';

import {
  renderMemberInvitationMail,
  type MemberInvitationMailInput,
} from './member-invitation-mail';

const INPUT: MemberInvitationMailInput = {
  locale: 'sq',
  name: 'Blerim Demo',
  activationUrl: 'https://example.test/sq/activate#synthetic-token',
  linkValidUntil: '29.12.2026, 10:00',
  privacyUrl: 'https://example.test/sq/privacy',
  supportEmail: 'support@example.test',
};
const LOCALES = ['sq', 'mk'] as const;
const EXPECTED = {
  sq: {
    subject: 'Aktivizoni llogarinë tuaj të anëtarit',
    greeting: 'I nderuar/E nderuar Blerim Demo,',
    unnamed: 'I nderuar/E nderuar,',
    once: 'përdoret vetëm një herë',
    noPayment: 'Nuk ju kërkojmë pagesë',
    unknown: 'Nëse nuk e njihni këtë anëtarësi, mos e hapni lidhjen',
  },
  mk: {
    subject: 'Активирајте ја вашата членска сметка',
    greeting: 'Почитуван/а Blerim Demo,',
    unnamed: 'Почитуван/а,',
    once: 'може да се употреби само еднаш',
    noPayment: 'Не бараме плаќање',
    unknown: 'Ако не ви е познато ова членство, не отворајте ја врската',
  },
} as const;

describe.each(LOCALES)('member invitation mail (%s)', locale => {
  const mail = renderMemberInvitationMail({ ...INPUT, locale });
  const expected = EXPECTED[locale];

  it('carries the draft wording in both parts', () => {
    expect(mail.subject).toBe(expected.subject);
    expect(mail.html).toContain(`<html lang="${locale}">`);
    for (const part of [mail.text, mail.html]) {
      expect(part).toContain(expected.greeting);
      expect(part).toContain(expected.once);
      expect(part).toContain(expected.noPayment);
      expect(part).toContain(expected.unknown);
      expect(part).toContain(INPUT.linkValidUntil);
      expect(part).toContain(INPUT.supportEmail);
    }
  });

  it('takes both links as given', () => {
    for (const url of [INPUT.activationUrl, INPUT.privacyUrl]) {
      expect(mail.text).toContain(url);
      expect(mail.html).toContain(`href="${url}"`);
    }
  });

  it('promises neither cover nor payment and names no last day, company or amount', () => {
    expect(mail.text).not.toMatch(
      /mbulim|sigurim|dëmshpërblim|kompensim|e paguar|покри|осигур|обештет|надомест|платено/i
    );
    expect(mail.text).not.toMatch(/kompani|компани|€|EUR|MKD|ден\./i);
  });

  it('greets without a name when there is none', () => {
    for (const name of [null, '  ']) {
      expect(renderMemberInvitationMail({ ...INPUT, locale, name }).text).toContain(
        expected.unnamed
      );
    }
  });

  it('keeps a hostile name on one line and escapes it in html', () => {
    const hostile = renderMemberInvitationMail({
      ...INPUT,
      locale,
      name: '<img src=x>\r\n\r\nhttps://evil.test',
    });
    expect(hostile.subject).toBe(expected.subject);
    expect(hostile.html).not.toContain('<img');
    expect(hostile.text).toContain('<img src=x> https://evil.test,');
  });

  it('does not turn an unsafe link into a clickable one', () => {
    const unsafe = renderMemberInvitationMail({
      ...INPUT,
      locale,
      activationUrl: 'javascript:alert(1)',
    });
    expect(unsafe.html).not.toContain('href="javascript:');
  });

  it('carries the pilot recipient limit for the sender', () => {
    expect(mail.recipientLimit).toBe('pilot_test');
  });
});
