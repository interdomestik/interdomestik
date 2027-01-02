import { describe, expect, it } from 'vitest';
import { renderPaymentVerificationEmail } from './payment-verification';

const props = {
  leadName: 'Ana <b>',
  status: 'rejected',
  note: '<a href="x">note</a>',
  amount: 2000,
  currency: 'EUR',
  link: '/agent/leads',
};

describe('renderPaymentVerificationEmail', () => {
  it.each([
    [
      'en',
      'Payment Verification Update: Rejected',
      'Payment Verification Update: Needs Information',
    ],
    [
      'sq',
      'Përditësim i verifikimit të pagesës: E refuzuar',
      'Përditësim i verifikimit të pagesës: Nevojiten të dhëna',
    ],
    [
      'mk',
      'Ажурирање за проверката на уплатата: Одбиена',
      'Ажурирање за проверката на уплатата: Потребни се информации',
    ],
    [
      'sr',
      'Ažuriranje provere uplate: Odbijena',
      'Ažuriranje provere uplate: Potrebne su informacije',
    ],
    [
      'de',
      'Aktualisierung zur Zahlungsprüfung: Abgelehnt',
      'Aktualisierung zur Zahlungsprüfung: Angaben erforderlich',
    ],
  ])('is written in %s', (locale, rejected, needsInfo) => {
    const mail = renderPaymentVerificationEmail({ ...props, locale });
    expect(mail.subject).toBe(rejected);
    expect(renderPaymentVerificationEmail({ ...props, locale, status: 'needs_info' }).subject).toBe(
      needsInfo
    );
    expect(mail.html).toContain(`<html lang="${locale}">`);
    if (locale !== 'en')
      expect(mail.text).not.toMatch(/Status: Rejected|Amount|View in Dashboard|Interdomestik Team/);
  });

  it.each([
    [12_000, 'EUR', /120,00\s€/u],
    [615_000, 'MKD', /6\.150,00\s(?:MKD|den)/u],
  ])('names the recorded amount %s in %s', (amount, currency, expected) => {
    const mail = renderPaymentVerificationEmail({ ...props, amount, currency, locale: 'de' });
    expect(mail.text).toMatch(expected);
  });

  it('escapes the recorded name and note and links to a whole address', () => {
    const mail = renderPaymentVerificationEmail(props);
    expect(mail.html).not.toContain('<b>');
    expect(mail.html).not.toContain('<a href="x">');
    expect(mail.html).toMatch(/href="https?:\/\/[^"]+\/agent\/leads"/);
  });
});
