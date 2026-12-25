import { describe, expect, it } from 'vitest';
import { renderSignInOtpEmail } from '../../sign-in-otp-email';
import { renderPasswordResetEmail } from './auth';

describe('renderPasswordResetEmail', () => {
  it('fits both a forgotten password and a new member, and links only the given URL', () => {
    const url = 'https://ks.example.test/en/reset-password?token=abc';
    const email = renderPasswordResetEmail({ resetUrl: url });

    expect(email.subject).toBe('Set your password');
    expect(email.text).toContain(url);
    expect(email.text).toContain('membership was just created');
    expect(email.text).toContain('expires in 1 hour');
    expect(email.text).not.toMatch(/we received a request/i);
  });

  it.each([
    ['sq', 'Vendosni fjalëkalimin tuaj', 'Vendos fjalëkalimin', 'skadon pas 1 ore'],
    ['mk', 'Поставете ја вашата лозинка', 'Постави лозинка', 'истекува за 1 час'],
    ['sr', 'Postavite svoju lozinku', 'Postavi lozinku', 'ističe za 1 sat'],
    ['de', 'Legen Sie Ihr Passwort fest', 'Passwort festlegen', 'nach 1 Stunde'],
  ])(
    'is written in %s, the language of the page the link returns to',
    (locale, subject, cta, hour) => {
      const page = encodeURIComponent(`https://ks.example.test/${locale}/reset-password`);
      const url = `https://ks.example.test/api/auth/reset-password/abc?callbackURL=${page}`;
      const email = renderPasswordResetEmail({ resetUrl: url });

      expect(email.subject).toBe(subject);
      expect(email.text).toContain(`${cta}: ${url}`);
      expect(email.text).toContain(hour);
      expect(email.text).not.toMatch(/set a new password|expires in/i);
      expect(email.html).toContain(`<html lang="${locale}">`);
    }
  );

  it.each([
    '/api/auth/reset-password/abc?callbackURL=%2Fmk%2Freset-password',
    '/mk/reset-password',
  ])('reads the language from %s', path => {
    const email = renderPasswordResetEmail({ resetUrl: `https://ks.example.test${path}` });
    expect(email.subject).toBe('Поставете ја вашата лозинка');
  });

  it.each(['not a url', 'https://ks.example.test/reset-password?token=abc'])(
    'stays English when %s names no language',
    resetUrl => {
      expect(renderPasswordResetEmail({ resetUrl }).subject).toBe('Set your password');
    }
  );
});

describe('renderSignInOtpEmail', () => {
  it.each([
    [
      'sq',
      'Kodi juaj për konfirmimin e email-it',
      'Përdoreni kodin me 6 shifra për të konfirmuar email-in dhe për të vazhduar. Vlen 5 minuta; vlen vetëm kodi më i ri. Nuk konfirmon pagesë, anëtarësi aktive, kërkesë për dëm apo rast të pranuar.',
    ],
    [
      'mk',
      'Код за потврда на е-поштата',
      'Користете го 6-цифрениот код за да ја потврдите е-поштата и да продолжите. Важи 5 минути; важи само најновиот код. Не потврдува плаќање, активно членство, барање за надомест или прифатен случај.',
    ],
  ] as const)('renders the complete confirmation copy for %s', (locale, subject, body) => {
    const code = '012345';
    const mail = renderSignInOtpEmail(code, locale);

    expect(mail.subject).toBe(subject);
    expect(mail.text).toBe(`${body}\n\n${code}`);
    expect(mail.html).toContain(subject);
    expect(mail.html).toContain(body);
    expect(mail.html).toContain(code);
    expect(mail.html).not.toContain(renderSignInOtpEmail(code, 'en').subject);
  });
});
