import { describe, expect, it } from 'vitest';

import sqInjuryJourney from './sq/injuryJourney.json';
import sqPropertyJourney from './sq/propertyJourney.json';
import {
  freeStartLocaleMessages as localeMessages,
  sqFreeStartMessages as sq,
} from './free-start-test-messages';

function collectCopyValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object') return [];
  return Object.values(value).flatMap(collectCopyValues);
}
function collectKeyPaths(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return child && typeof child === 'object' ? collectKeyPaths(child, path) : [path];
  });
}

function secureSaveCopy(messages: (typeof localeMessages)[keyof typeof localeMessages]) {
  return JSON.parse((messages.freeStart as { secureSave: string }).secureSave) as unknown;
}

function recoveryCopy(messages: (typeof localeMessages)[keyof typeof localeMessages]) {
  return (
    JSON.parse((messages.freeStart as { secureSave: string }).secureSave) as {
      recovery: Record<string, unknown>;
    }
  ).recovery;
}

describe('premium Free Start copy contract', () => {
  it.each(Object.entries(localeMessages))(
    '%s distinguishes optional saved facts from the temporary generated result',
    (_locale, messages) => {
      const boundary = messages.freeStart.trustBoundary;
      const truth = messages.freeStart.trustBoundary.body;
      const noRecoveryTruth = (
        JSON.parse(messages.freeStart.secureSaveReviewCopy) as { noRecovery?: string }
      ).noRecovery;
      expect(boundary.heading.trim()).not.toHaveLength(0);
      expect(boundary.heading).toMatch(/result|rezultat|rezultat|резултат/i);
      expect(truth).toMatch(/automatic|automatik|automatski|автоматски/i);
      expect(truth).toMatch(/successful|suksessh|uspešn|успешн/i);
      expect(truth).toMatch(/facts|fakte|činjenic|факт/i);
      expect(truth).toMatch(/temporary|përkohsh|privremen|привремен/i);
      expect(truth).toMatch(/not saved|nuk ruhet|nije sačuvan|не се зачувува/i);
      expect(truth).toMatch(/no case|nuk hap|nije otvoren|не се отвора/i);
      // prettier-ignore
      expect(noRecoveryTruth).toMatch(/nothing saves automatically|asgjë nuk ruhet automatikisht|ništa se ne čuva automatski|ништо не се зачувува автоматски/i);
      expect(noRecoveryTruth).toMatch(/temporary|përkohsh|privremen|привремен/i);
      expect(noRecoveryTruth).toMatch(/not saved|nuk ruhet|nije sačuvan|не се зачувува/i);
      expect(noRecoveryTruth).toMatch(/no case|nuk hap|nije otvoren|не се отвора/i);
    }
  );

  it.each(Object.entries(localeMessages))(
    'IDA-FST-014 %s clearly states Free Start organizes information without creating representation, claim acceptance, insurer submission, or advice',
    (_locale, messages) => {
      const truth = messages.freeStart.trustBoundary.body;
      const noRecoveryTruth = (
        JSON.parse(messages.freeStart.secureSaveReviewCopy) as { noRecovery?: string }
      ).noRecovery;

      for (const text of [truth, noRecoveryTruth]) {
        expect(text).toMatch(/organiz|организира/i);
        expect(text).toMatch(/representation|përfaqësim|zastupanj|застапувањ/i);
        expect(text).toMatch(/\bclaim|kërkesë|zahtev|барање/i);
        expect(text).toMatch(/insurer|sigurues|osiguravač|осигурувач/i);
        expect(text).toMatch(/advice|këshillë|savet|совет/i);
      }
    }
  );

  it('keeps the same premium organizer keys in every locale', () => {
    const keys = Object.values(localeMessages).map(messages =>
      Object.keys(messages.freeStart.selectedSituation).sort()
    );

    expect(keys).toEqual([keys[0], keys[0], keys[0], keys[0]]);
  });

  it('keeps the complete successful-result contract in every locale', () => {
    const resultCopies = Object.values(localeMessages).map(
      messages => (messages.freeStart as { result?: unknown }).result
    );

    expect(resultCopies.every(Boolean)).toBe(true);
    const keys = resultCopies.map(result => collectKeyPaths(result).sort());
    expect(keys).toEqual([keys[0], keys[0], keys[0], keys[0]]);
  });
  it.each(Object.entries(localeMessages))(
    '%s uses plain-language review copy instead of public triage jargon',
    (_locale, messages) => {
      const publicCopy = collectCopyValues(messages.freeStart).join(' ');

      expect(publicCopy).not.toMatch(/triage|triage-u|trija[zž]|trijaža|тријаж/i);
    }
  );

  it('keeps internal intake jargon out of Albanian public organizer handoffs', () => {
    const publicCopy = [
      ...collectCopyValues(sq.freeStart),
      ...collectCopyValues(sqInjuryJourney.injuryJourney.evidence),
      ...collectCopyValues(sqPropertyJourney.propertyJourney.evidence),
    ].join(' ');

    expect(publicCopy).not.toMatch(/intake/i);
  });

  it('C29 keeps the secure-save lifecycle keys identical in SQ, EN, SR and MK', () => {
    const secureSaveCopies = Object.values(localeMessages).map(secureSaveCopy);
    const reviewCopies = Object.values(localeMessages).map(messages =>
      JSON.parse((messages.freeStart as { secureSaveReviewCopy: string }).secureSaveReviewCopy)
    );

    expect(secureSaveCopies.every(Boolean)).toBe(true);
    const keys = secureSaveCopies.map(copy => collectKeyPaths(copy).sort());
    expect(keys).toEqual([keys[0], keys[0], keys[0], keys[0]]);
    const reviewKeys = reviewCopies.map(copy => collectKeyPaths(copy).sort());
    expect(reviewKeys).toEqual([reviewKeys[0], reviewKeys[0], reviewKeys[0], reviewKeys[0]]);
  });

  it('C33 keeps the browser-recovery keys identical in SQ, EN, SR and MK', () => {
    const copies = Object.values(localeMessages).map(recoveryCopy);
    const keys = copies.map(copy => collectKeyPaths(copy).sort());
    expect(keys).toEqual([keys[0], keys[0], keys[0], keys[0]]);
  });

  it('IDA-FST-004 keeps the pre-persistence disclosure contract identical in every locale', () => {
    const copies = Object.values(localeMessages).map(
      messages => messages.freeStart.localRecoveryDisclosure
    );
    const keys = copies.map(copy => collectKeyPaths(copy).sort());

    expect(keys).toEqual([keys[0], keys[0], keys[0], keys[0]]);
  });

  it.each(Object.entries(localeMessages))(
    'IDA-FST-004 %s discloses scope, shared-browser risk, lifecycle and secure handoff',
    (_locale, messages) => {
      const copy = collectCopyValues(messages.freeStart.localRecoveryDisclosure).join(' ');

      expect(copy).toMatch(/vehicle|automjet|vozil|возил/i);
      expect(copy).toMatch(/property|pron|imovin|имот/i);
      expect(copy).toMatch(/injury|lëndim|povred|повред/i);
      expect(copy).toMatch(/document|dokument|документ/i);
      expect(copy).toMatch(/shared|përbashk|zajednič|споделен/i);
      expect(copy).toMatch(/30/);
      expect(copy).toMatch(/discard|h[ei]dh|odbac|отфрл/i);
      expect(copy).toMatch(/secure|sigurt|bezbed|безбед/i);
      expect(copy).toMatch(/review|rishikon|pregleda|преглед/i);
    }
  );

  it.each(Object.entries(localeMessages))(
    'C33 %s distinguishes local recovery, discard and verified secure save',
    (_locale, messages) => {
      // prettier-ignore
      const recovery = recoveryCopy(messages) as { body: string; privateDevice: string }, copy = collectCopyValues(recovery).join(' '), secure = collectCopyValues(secureSaveCopy(messages)).join(' '), idle = (secureSaveCopy(messages) as { status: { idle: string } }).status.idle, truth = messages.freeStart.trustBoundary.body;
      expect(copy).toMatch(/browser|shfletues|pregledač|прелистувач/i);
      expect(copy).toMatch(/30/);
      expect(copy).toMatch(/discard|hidh|odbaci|отфрли/i);
      expect(copy).toMatch(/secure|sigurt|bezbed|безбед/i);
      expect(copy).toMatch(/device|pajisje|uređaj|уред/i);
      expect(secure).toMatch(/browser|shfletues|pregledač|прелистувач/i);
      expect(idle).not.toMatch(/automatic|automatik|automatski|автоматски/i);
      // prettier-ignore
      expect([/only in this browser|vetëm në këtë shfletues|samo u ovom pregledaču|само во овој прелистувач/i.test(recovery.body), /not secure save.*cross-device|nuk është ruajtje e sigurt.*ndërmjet pajisjeve|nije bezbedno čuvanje.*drugim uređajima|не е безбедно зачувување.*други уреди/i.test(recovery.body), /use a private device|përdor(?:ni)? pajisje private|koristite privatan uređaj|користете приватен уред/i.test(recovery.privateDevice), /cleared site data|pastrimi i të dhënave|brisanje podataka|бришењето податоци/i.test(recovery.privateDevice), /browser policy|politika e shfletuesit|pravila pregledača|правилата на прелистувачот/i.test(recovery.privateDevice), /no secure or cross-device|nuk ka ndodhur ruajtje e sigurt ose ndërmjet pajisjeve|nije izvršeno bezbedno čuvanje niti čuvanje na drugim uređajima|нема безбедно зачувување ниту зачувување на други уреди/i.test(idle), /deliberate|zgjedhur|namerno|намерно/i.test(truth), /verified-email|email të verifikuar|potvrđenim emailom|потврдена е-пошта/i.test(truth), /devices|pajisjeve|uređaja|уреди/i.test(truth)]).not.toContain(false);
    }
  );

  it('keeps the optional save-entry contract identical in SQ, EN, SR and MK', () => {
    const copies = Object.values(localeMessages).map(messages => messages.freeStart.saveEntry);
    const keys = copies.map(copy => collectKeyPaths(copy).sort());

    // prettier-ignore
    expect(keys[0]).toEqual(['close', 'heading', 'manage', 'open', 'status.device', 'status.neutral']);
    expect(keys).toEqual([keys[0], keys[0], keys[0], keys[0]]);
  });

  it.each(Object.entries(localeMessages))(
    '%s keeps the collapsed save status conservative about what storage holds',
    (_locale, messages) => {
      const entry = messages.freeStart.saveEntry;

      // The fallback status may never claim absence: unavailable storage cannot be read, and an
      // idle recovery window can still leave a superseded device record in place. It describes the
      // page instead, and never claims any save has happened.
      expect(entry.status.neutral).not.toMatch(/nothing|asgjë|ništa|ништо/i);
      expect(entry.status.neutral).not.toMatch(/\bsaved\b|është ruajtur|je sačuvano|е зачувано/i);
      expect(entry.status.neutral).toMatch(/page|faqe|stranica|страница/i);
      // The positive device claim is only ever used for states that prove a kept copy.
      expect(entry.status.device).toMatch(/browser|shfletues|pregledač|прелистувач/i);
      expect(entry.status.device).toMatch(/device|pajisje|uređaj|уред/i);
      expect(collectCopyValues(entry).join(' ')).not.toMatch(
        /automatic|automatik|automatski|автоматски/i
      );
    }
  );

  it.each(Object.entries(localeMessages))(
    '%s keeps one short service limit beside the full temporary-result explanation',
    (_locale, messages) => {
      const boundary = messages.freeStart.trustBoundary;

      // The short line carries the permanent service limit without repeating the storage and
      // temporary-result paragraph that now belongs to the optional summary action and the result.
      expect(boundary.short.length).toBeLessThan(boundary.body.length);
      expect(boundary.short).toMatch(/organiz|организира/i);
      expect(boundary.short).toMatch(/no case|nuk hapet|nijedan slučaj|не се отвора/i);
      expect(boundary.short).toMatch(/insurer|sigurues|osiguravač|осигурувач/i);
      expect(boundary.short).toMatch(/advice|këshillë|savet|совет/i);
      expect(boundary.short).not.toMatch(/30/);
      expect(boundary.short).not.toMatch(/browser|shfletues|pregledač|прелистувач/i);
    }
  );

  it.each(Object.entries(localeMessages))(
    'C29 %s states verified-email resume, bounded storage, conflict and permanent deletion truth',
    (locale, messages) => {
      const copy = collectCopyValues(secureSaveCopy(messages)).join(' ');

      expect(copy).toMatch(/email|e-pošt|е-пошт/i);
      expect(copy).toMatch(/device|pajisje|uređaj|уред/i);
      expect(copy).toMatch(/vehicle|property|automjet|pron|vozil|imovin|возил|имот/i);
      expect(copy).toMatch(/medical|mjek|zdrav|медицин|здрав/i);
      expect(copy).toMatch(/document|dokument|документ/i);
      expect(copy).toMatch(/conflict|changed|ndrysh|sukob|konflikt|izmen|конфликт|измен/i);
      expect(copy).toMatch(/permanent|përfundim|trajno|trajno|трајно/i);
      if (locale === 'sq') expect(copy).not.toMatch(/triazh|intake/i);
    }
  );
});
