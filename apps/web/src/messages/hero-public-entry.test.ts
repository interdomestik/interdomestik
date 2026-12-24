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
  'titleAccent',
  'subtitle',
  'membershipLink',
  'vehicle',
  'injury',
  'property',
  'flight',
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
  'privacyBody',
  'offer',
  'today',
  'after',
  'step',
  'memberEyebrow',
  'memberTitle',
  'memberSubtitle',
  'memberPrimary',
  'memberSecondary',
] as const;

const byName = (a: string, b: string) => a.localeCompare(b);

/** Every sentence of a catalogue branch with its path, so a nested gap cannot hide. */
function leaves(value: unknown, path = ''): [string, unknown][] {
  if (typeof value !== 'object' || value === null) return [[path, value]];
  return Object.entries(value).flatMap(([key, child]) => leaves(child, `${path}.${key}`));
}

describe('hero.publicEntry messages', () => {
  it.each(Object.entries(locales))('%s has the complete public-entry contract', (_, messages) => {
    const publicEntry = messages.hero.publicEntry;

    expect(Object.keys(publicEntry).sort(byName)).toEqual([...requiredKeys].sort(byName));
    const texts = leaves(publicEntry);
    expect(texts.map(([path]) => path).sort(byName)).toEqual(
      leaves(sq.hero.publicEntry)
        .map(([path]) => path)
        .sort(byName)
    );
    for (const [path, text] of texts) {
      expect(typeof text === 'string' && text.trim() !== '', path).toBe(true);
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
      'Shërbim asistence për dëme: udhëzime falas për të gjithë, ndihmë me dokumentet për anëtarët.'
    );
    expect(mk.hero.publicEntry.subtitle).toBe(
      'Услуга за помош при штети: бесплатни упатства за сите, помош со документите за членовите.'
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

  it('states the reviewed flight limit word for word', () => {
    expect([sq.hero.publicEntry.after.flights, mk.hero.publicEntry.after.flights]).toEqual([
      'Për fluturimet e vonuara ose të anuluara ofrojmë vetëm udhëzime falas. Aktualisht nuk hapim raste për to.',
      'За одложени или откажани летови нудиме само бесплатни упатства. Во моментов не отвораме случаи за нив.',
    ]);
  });

  it('asks to be written to, and never to send, while sending is not open', () => {
    const send = /Dërgoni|Испратете|\bsend\b|Pošaljite|Senden/i;
    for (const [locale, { hero }] of Object.entries(locales)) {
      const { offer } = hero.publicEntry;
      expect(`${offer.body} ${offer.action}`, locale).not.toMatch(send);
    }
  });

  it('promises guidance after an accident, not speed like an emergency service', () => {
    const speed = /shpejt|брза|quick|fast|brza|schnell/i;
    for (const [locale, { hero }] of Object.entries(locales)) {
      expect(hero.publicEntry.after.shortcut, locale).not.toMatch(speed);
    }
  });
});
