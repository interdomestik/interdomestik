import de from './de/hero.json';
import en from './en/hero.json';
import mkFreeStart from './mk/freeStart.json';
import mk from './mk/hero.json';
import sqAuth from './sq/auth.json';
import sqFreeStart from './sq/freeStart.json';
import sq from './sq/hero.json';
import sr from './sr/hero.json';
import { describe, expect, it } from 'vitest';

const locales = { sq, en, sr, mk, de } as const;
const requiredKeys = [
  'eyebrow',
  'title',
  'subtitle',
  'vehicle',
  'injury',
  'property',
  'flight',
  'reassuranceTitle',
  'reassuranceBody',
  'helpTitle',
  'helpDiaspora',
  'helpNoCase',
  'helpSharedNumber',
  'whatsappAction',
  'viberAction',
  'viberCopied',
  'viberCopyFailed',
  'availability',
  'emergency',
  'closedBody',
  'closedContact',
  'privacyTitle',
  'privacyBody',
  'membershipPrompt',
  'membershipBody',
  'membershipLabel',
  'memberEyebrow',
  'memberTitle',
  'memberSubtitle',
  'memberPrimary',
  'memberSecondary',
] as const;

describe('hero.publicEntry messages', () => {
  it.each(Object.entries(locales))('%s has the complete public-entry contract', (_, messages) => {
    const publicEntry = messages.hero.publicEntry;

    expect(Object.keys(publicEntry).sort()).toEqual([...requiredKeys].sort());
    for (const key of requiredKeys) {
      expect(publicEntry[key].trim()).not.toBe('');
    }
  });

  it('keeps unsupported quantitative and guarantee claims out of the new hero copy', () => {
    const forbidden = /4\.9|8[.,]500|100\s?%|24\/7|guarantee|guaranteed|garant|без успех/i;

    for (const messages of Object.values(locales)) {
      expect(JSON.stringify(messages.hero.publicEntry)).not.toMatch(forbidden);
    }
  });

  it('keeps the approved explanation of the service in Albanian and Macedonian', () => {
    expect(sq.hero.publicEntry.subtitle).toBe(
      'Ju ndihmojmë të mblidhni faktet për kërkesën tuaj për dëmshpërblim.'
    );
    expect(mk.hero.publicEntry.subtitle).toBe(
      'Ви помагаме да ги соберете фактите за Вашето барање за надомест на штета.'
    );
  });

  it('keeps the emergency sentence word for word', () => {
    expect(
      Object.fromEntries(
        Object.entries(locales).map(([locale, { hero }]) => [locale, hero.publicEntry.emergency])
      )
    ).toEqual({
      sq: 'Në rrezik të menjëhershëm, kontaktoni shërbimet lokale të emergjencës.',
      en: 'If you are in immediate danger, contact your local emergency services.',
      sr: 'Ako ste u neposrednoj opasnosti, obratite se lokalnim hitnim službama.',
      mk: 'Ако сте во непосредна опасност, контактирајте ги локалните служби за итни случаи.',
      de: 'Wenn Sie in unmittelbarer Gefahr sind, kontaktieren Sie den örtlichen Notruf.',
    });
  });

  it('addresses Albanian visitors formally on the home and sign-in pages', () => {
    const { rememberMe, showPassword, submit, registerLink } = sqAuth.auth.login;
    const { memberPrimary, memberSecondary, viberAction, whatsappAction } = sq.hero.publicEntry;
    const { details } = sqFreeStart.freeStart;
    const singular =
      /(?:^|\s)(?:hap|hyr|nis|fillo|shfaq|kopjo|zgjidh|plotëso|shto|kthehu|dëshiron|merresh)(?:\s|$|[.?])/i;
    for (const text of [
      rememberMe,
      showPassword,
      submit,
      registerLink,
      memberPrimary,
      memberSecondary,
      viberAction,
      whatsappAction,
      ...Object.values(details),
    ]) {
      expect(text).not.toMatch(singular);
    }
  });

  it('keeps English working words out of the guided facts in Albanian and Macedonian', () => {
    for (const { choose, completion, details, preview, steps, support, trust } of [
      sqFreeStart.freeStart,
      mkFreeStart.freeStart,
    ]) {
      const texts: string[] = [];
      JSON.stringify([choose, completion, details, preview, steps, support, trust], (_, value) => {
        if (typeof value === 'string') texts.push(value);
        return value;
      });
      expect(texts.join('\n')).not.toMatch(/intake|follow-up|trust|hotline|skelet|скелет/i);
    }
  });
});
