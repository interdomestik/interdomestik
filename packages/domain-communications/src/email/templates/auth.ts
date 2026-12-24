import { recipientLocales, type RecipientLocale } from '../../recipient-locales';
import { buildEmailTemplate, DEFAULT_APP_NAME } from './base';

// One email serves "forgot password" and a newly converted member's first password (ACQ-2b2,
// owner decision B), so the copy never claims the reader asked for it.
const COPY: Record<
  RecipientLocale,
  { title: string; intro: string; details: string[]; cta: string; footer?: string }
> = {
  en: {
    title: 'Set your password',
    intro:
      'Use the button below to set a new password for your Interdomestik account. If your membership was just created, this is how you sign in for the first time.',
    details: [
      'If you did not expect this email, you can safely ignore it; your password stays unchanged.',
      'For security, this link expires in 1 hour.',
    ],
    cta: 'Set password',
  },
  sq: {
    title: 'Vendosni fjalëkalimin tuaj',
    intro:
      'Përdorni butonin më poshtë për të vendosur një fjalëkalim të ri për llogarinë tuaj në Interdomestik. Nëse anëtarësia juaj sapo është krijuar, kështu hyni për herë të parë.',
    details: [
      'Nëse nuk e prisnit këtë email, mund ta injoroni; fjalëkalimi juaj mbetet i pandryshuar.',
      'Për siguri, kjo lidhje skadon pas 1 ore.',
    ],
    cta: 'Vendos fjalëkalimin',
    footer: `Ekipi i ${DEFAULT_APP_NAME}`,
  },
  mk: {
    title: 'Поставете ја вашата лозинка',
    intro:
      'Користете го копчето подолу за да поставите нова лозинка за вашата сметка на Interdomestik. Ако вашето членство штотуку е креирано, вака се најавувате за првпат.',
    details: [
      'Ако не ја очекувавте оваа е-пошта, можете слободно да ја занемарите; вашата лозинка останува непроменета.',
      'Од безбедносни причини, оваа врска истекува за 1 час.',
    ],
    cta: 'Постави лозинка',
    footer: `Тимот на ${DEFAULT_APP_NAME}`,
  },
  sr: {
    title: 'Postavite svoju lozinku',
    intro:
      'Upotrebite dugme ispod da postavite novu lozinku za svoj Interdomestik nalog. Ako je vaše članstvo upravo otvoreno, ovako se prijavljujete prvi put.',
    details: [
      'Ako niste očekivali ovaj mejl, možete ga zanemariti; vaša lozinka ostaje ista.',
      'Iz bezbednosnih razloga, ova veza ističe za 1 sat.',
    ],
    cta: 'Postavi lozinku',
    footer: `${DEFAULT_APP_NAME} tim`,
  },
  de: {
    title: 'Legen Sie Ihr Passwort fest',
    intro:
      'Über die Schaltfläche unten legen Sie ein neues Passwort für Ihr Interdomestik-Konto fest. Wenn Ihre Mitgliedschaft gerade erst angelegt wurde, melden Sie sich so zum ersten Mal an.',
    details: [
      'Wenn Sie diese E-Mail nicht erwartet haben, können Sie sie ignorieren; Ihr Passwort bleibt unverändert.',
      'Aus Sicherheitsgründen läuft dieser Link nach 1 Stunde ab.',
    ],
    cta: 'Passwort festlegen',
    footer: `Ihr ${DEFAULT_APP_NAME}-Team`,
  },
};

/**
 * The language of the page the link returns to (`callbackURL=/{locale}/reset-password`): the
 * page the reader asked from, or the member tenant's language for an activation invite.
 */
function resetLocale(resetUrl: string): RecipientLocale {
  if (!URL.canParse(resetUrl)) return 'en';
  const url = new URL(resetUrl);
  const callback = url.searchParams.get('callbackURL');
  const page = callback && URL.canParse(callback, url) ? new URL(callback, url) : url;
  const segment = page.pathname.split('/')[1];
  return recipientLocales.find(locale => locale === segment) ?? 'en';
}

export function renderPasswordResetEmail(params: { resetUrl: string }) {
  const locale = resetLocale(params.resetUrl);
  const copy = COPY[locale];
  return buildEmailTemplate({
    title: copy.title,
    intro: copy.intro,
    details: copy.details,
    ctaLabel: copy.cta,
    ctaUrl: params.resetUrl,
    footer: copy.footer,
    locale,
  });
}
