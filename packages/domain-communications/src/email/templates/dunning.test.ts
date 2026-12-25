import { describe, expect, it } from 'vitest';
import {
  renderPaymentFailedEmail,
  renderPaymentFinalWarningEmail,
  renderPaymentReminderEmail,
} from './dunning';

const params = {
  memberName: 'Member <name>',
  planName: 'Individual Plan',
  gracePeriodDays: 14,
  daysRemaining: 7,
  gracePeriodEndDate: '2026-11-20',
};
const renderers = [
  renderPaymentFailedEmail,
  renderPaymentReminderEmail,
  renderPaymentFinalWarningEmail,
];

describe('dunning template variants', () => {
  it.each(renderers)('preserves the ordinary variant when the flag is absent or false', render => {
    expect(render({ ...params, accessContinues: false })).toEqual(render(params));
    expect(render(params).text).toContain('your membership access ends');
    expect(render(params).text).not.toMatch(/24\/7|hotline/i);
  });

  it.each(renderers)('keeps payment facts and removes every loss-of-access claim', render => {
    const mail = render({ ...params, accessContinues: true });
    expect(mail.text).toContain('Individual Plan');
    expect(mail.text).toContain('2026-11-20');
    expect(mail.text).toContain('Payment grace period ends');
    expect(mail.text).toContain('/member/membership');
    expect(mail.text).not.toMatch(
      /access|benefits|suspend|re-subscribe|expires tomorrow|interruption/i
    );
    expect(mail.html).toContain('Member &lt;name&gt;');
    expect(mail.html).not.toContain('Member <name>');
  });

  it.each([
    ['en', 'Payment pending'],
    ['sq', 'Pagesë në pritje'],
    ['mk', 'Плаќање на чекање'],
    ['sr', 'Plaćanje na čekanju'],
    ['de', 'Zahlung ausstehend'],
  ])('provides payment-only copy for %s', (locale, title) => {
    for (const render of renderers) {
      const mail = render({ ...params, locale, accessContinues: true });
      expect(mail.subject).toContain(title);
      expect(mail.text).toContain(params.planName);
      expect(mail.text).toContain(params.gracePeriodEndDate);
    }
  });

  it.each([
    {
      locale: 'sq',
      subject: 'Pagesë në pritje — përditësoni mënyrën e pagesës',
      intro:
        'Përshëndetje Ana, pagesa juaj për IDA është ende në pritje. Ju lutemi kontrolloni mënyrën e pagesës.',
      plan: 'Plani',
      end: 'Afati shtesë i pagesës përfundon',
      days: 'Ditë të mbetura',
      cta: 'Përditësoni mënyrën e pagesës',
      footer: 'Ky rikujtim ka të bëjë me pagesën e abonimit tuaj.',
    },
    {
      locale: 'mk',
      subject: 'Плаќање на чекање — ажурирајте го начинот на плаќање',
      intro:
        'Здраво Ana, вашето плаќање за IDA сè уште е на чекање. Проверете го начинот на плаќање.',
      plan: 'План',
      end: 'Дополнителниот рок за плаќање завршува',
      days: 'Преостанати денови',
      cta: 'Ажурирајте го начинот на плаќање',
      footer: 'Овој потсетник се однесува на плаќањето на вашата претплата.',
    },
  ])(
    'renders every payment-only field in $locale',
    ({ locale, subject, intro, plan, end, days, cta, footer }) => {
      const input = { ...params, memberName: 'Ana', planName: 'IDA', accessContinues: true };
      const fields = [
        subject,
        intro,
        `${plan}: IDA`,
        `${end}: ${params.gracePeriodEndDate}`,
        `${days}: ${params.daysRemaining}`,
        cta,
        footer,
      ];
      for (const render of renderers) {
        const mail = render({ ...input, locale });
        const english = render({ ...input, locale: 'en' });
        expect(mail.subject).toBe(subject);
        for (const content of [mail.text, mail.html]) {
          expect(content).not.toContain(english.subject);
          expect(content).not.toMatch(/\bundefined\b|\bnull\b/);
          for (const field of fields) expect(content).toContain(field);
        }
      }
    }
  );

  it.each([
    ['sq', 'Pagesa dështoi', 'Rikujtimi i fundit', 'qasja juaj si anëtar përfundon'],
    ['mk', 'Плаќањето не успеа', 'Последен потсетник', 'вашиот членски пристап престанува'],
    ['sr', 'Plaćanje nije uspelo', 'Poslednji podsetnik', 'vaš članski pristup prestaje'],
    ['de', 'Zahlung fehlgeschlagen', 'Letzte Erinnerung', 'endet Ihr Mitgliederzugang'],
  ])('tells a member without cover in %s that access ends', (locale, failed, final, ends) => {
    const input = { ...params, locale };
    expect(renderPaymentFailedEmail(input).subject).toContain(failed);
    expect(renderPaymentFinalWarningEmail(input).subject).toContain(final);
    expect(renderPaymentReminderEmail(input).subject).not.toContain('Payment');
    for (const render of renderers) {
      const mail = render(input);
      expect(mail.text).toContain(ends);
      expect(mail.html).toContain(`<html lang="${locale}">`);
      expect(mail.text).not.toMatch(/Payment|your membership|Update/);
    }
  });

  it('uses the existing English default for an unsupported locale', () => {
    expect(renderPaymentFailedEmail({ ...params, accessContinues: true, locale: 'xx' })).toEqual(
      renderPaymentFailedEmail({ ...params, accessContinues: true, locale: 'en' })
    );
  });
});
