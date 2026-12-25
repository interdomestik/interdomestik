import { recipientLocales } from '../../recipient-locales';
import type { EmailTemplate } from './types';
import { buildEmailTemplate, DEFAULT_APP_URL, joinUrl } from './base';

type DunningParams = {
  accessContinues?: boolean;
  locale?: string;
  memberName: string;
  planName: string;
  gracePeriodEndDate: string;
};

export function renderPaymentFailedEmail(
  params: DunningParams & { gracePeriodDays: number }
): EmailTemplate {
  return renderPaymentFacts(params, 'failedTitle');
}

export function renderPaymentReminderEmail(
  params: DunningParams & { daysRemaining: number }
): EmailTemplate {
  return renderPaymentFacts(params, 'title');
}

export function renderPaymentFinalWarningEmail(params: DunningParams): EmailTemplate {
  return renderPaymentFacts(params, 'finalTitle');
}

const PAYMENT_FACTS = {
  en: {
    title: 'Payment pending — update your payment method',
    failedTitle: 'Payment failed — update your payment method',
    finalTitle: 'Last reminder: update your payment method',
    accessEnds:
      'If the payment is not updated by the end of the grace period, your membership access ends.',
    intro: (name: string, plan: string) =>
      `Hi ${name}, your payment for ${plan} is still pending. Please review your payment method.`,
    plan: 'Plan',
    end: 'Payment grace period ends',
    days: 'Days remaining',
    cta: 'Update Payment Method',
    footer: 'This reminder concerns your subscription payment.',
  },
  sq: {
    title: 'Pagesë në pritje — përditësoni mënyrën e pagesës',
    failedTitle: 'Pagesa dështoi — përditësoni mënyrën e pagesës',
    finalTitle: 'Rikujtimi i fundit: përditësoni mënyrën e pagesës',
    accessEnds:
      'Nëse pagesa nuk përditësohet deri në fund të afatit shtesë, qasja juaj si anëtar përfundon.',
    intro: (name: string, plan: string) =>
      `Përshëndetje ${name}, pagesa juaj për ${plan} është ende në pritje. Ju lutemi kontrolloni mënyrën e pagesës.`,
    plan: 'Plani',
    end: 'Afati shtesë i pagesës përfundon',
    days: 'Ditë të mbetura',
    cta: 'Përditësoni mënyrën e pagesës',
    footer: 'Ky rikujtim ka të bëjë me pagesën e abonimit tuaj.',
  },
  mk: {
    title: 'Плаќање на чекање — ажурирајте го начинот на плаќање',
    failedTitle: 'Плаќањето не успеа — ажурирајте го начинот на плаќање',
    finalTitle: 'Последен потсетник: ажурирајте го начинот на плаќање',
    accessEnds:
      'Ако плаќањето не се ажурира до крајот на дополнителниот рок, вашиот членски пристап престанува.',
    intro: (name: string, plan: string) =>
      `Здраво ${name}, вашето плаќање за ${plan} сè уште е на чекање. Проверете го начинот на плаќање.`,
    plan: 'План',
    end: 'Дополнителниот рок за плаќање завршува',
    days: 'Преостанати денови',
    cta: 'Ажурирајте го начинот на плаќање',
    footer: 'Овој потсетник се однесува на плаќањето на вашата претплата.',
  },
  sr: {
    title: 'Plaćanje na čekanju — ažurirajte način plaćanja',
    failedTitle: 'Plaćanje nije uspelo — ažurirajte način plaćanja',
    finalTitle: 'Poslednji podsetnik: ažurirajte način plaćanja',
    accessEnds:
      'Ako plaćanje ne bude ažurirano do kraja dodatnog roka, vaš članski pristup prestaje.',
    intro: (name: string, plan: string) =>
      `Zdravo ${name}, vaše plaćanje za ${plan} je i dalje na čekanju. Proverite način plaćanja.`,
    plan: 'Plan',
    end: 'Dodatni rok za plaćanje ističe',
    days: 'Preostali dani',
    cta: 'Ažurirajte način plaćanja',
    footer: 'Ovaj podsetnik se odnosi na plaćanje vaše pretplate.',
  },
  de: {
    title: 'Zahlung ausstehend — Zahlungsmethode aktualisieren',
    failedTitle: 'Zahlung fehlgeschlagen — Zahlungsmethode aktualisieren',
    finalTitle: 'Letzte Erinnerung: Zahlungsmethode aktualisieren',
    accessEnds:
      'Wird die Zahlung nicht bis zum Ende der Kulanzfrist aktualisiert, endet Ihr Mitgliederzugang.',
    intro: (name: string, plan: string) =>
      `Hallo ${name}, Ihre Zahlung für ${plan} steht noch aus. Bitte überprüfen Sie Ihre Zahlungsmethode.`,
    plan: 'Tarif',
    end: 'Kulanzfrist für die Zahlung endet',
    days: 'Verbleibende Tage',
    cta: 'Zahlungsmethode aktualisieren',
    footer: 'Diese Erinnerung betrifft Ihre Abonnementzahlung.',
  },
};

// A sponsor-covered member keeps access, so only the payment facts are written; everyone else is
// also told that access ends with the grace period.
function renderPaymentFacts(
  params: DunningParams & { daysRemaining?: number; gracePeriodDays?: number },
  titleKey: 'title' | 'failedTitle' | 'finalTitle'
): EmailTemplate {
  const locale = recipientLocales.find(known => known === params.locale) ?? 'en';
  const copy = PAYMENT_FACTS[locale];
  const days = params.daysRemaining ?? params.gracePeriodDays;
  const intro = copy.intro(params.memberName, params.planName);
  return buildEmailTemplate({
    title: params.accessContinues ? copy.title : copy[titleKey],
    intro: params.accessContinues ? intro : `${intro} ${copy.accessEnds}`,
    details: [
      `${copy.plan}: ${params.planName}`,
      `${copy.end}: ${params.gracePeriodEndDate}`,
      ...(days === undefined ? [] : [`${copy.days}: ${days}`]),
    ],
    ctaLabel: copy.cta,
    ctaUrl: joinUrl(DEFAULT_APP_URL, '/member/membership'),
    footer: copy.footer,
    locale,
  });
}
