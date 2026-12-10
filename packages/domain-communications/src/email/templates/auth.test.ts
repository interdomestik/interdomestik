import { describe, expect, it } from 'vitest';
import { renderSignInOtpEmail } from '../../sign-in-otp-email';
import { renderPasswordResetEmail } from './auth';

describe('renderPasswordResetEmail', () => {
  it('fits both a forgotten password and a new member, and links only the given URL', () => {
    const url = 'https://ks.example.test/sq/reset-password?token=abc';
    const email = renderPasswordResetEmail({ resetUrl: url });

    expect(email.subject).toBe('Set your password');
    expect(email.text).toContain(url);
    expect(email.text).toContain('membership was just created');
    expect(email.text).toContain('expires in 1 hour');
    expect(email.text).not.toMatch(/we received a request/i);
  });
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
    expect(mail.html).toContain(`>${subject}</h2>`);
    expect(mail.html).toContain(`>${body}</p>`);
    expect(mail.html).toContain(`>${code}</div>`);
    expect(mail.html).not.toContain(renderSignInOtpEmail(code, 'en').subject);
  });
});
