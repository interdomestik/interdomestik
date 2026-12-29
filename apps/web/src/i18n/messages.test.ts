import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./routing', () => ({
  routing: {
    defaultLocale: 'en',
  },
}));

import { loadMessagesForNamespaces } from './messages';

function getArrayBlock(source: string, arrayName: string): string {
  const startToken = `export const ${arrayName} = [`;
  const start = source.indexOf(startToken);
  if (start === -1) {
    throw new Error(`Array ${arrayName} not found in messages.ts`);
  }
  const afterStart = source.slice(start + startToken.length);
  const end = afterStart.indexOf('] as const;');
  if (end === -1) {
    throw new Error(`Array ${arrayName} end marker not found in messages.ts`);
  }
  return afterStart.slice(0, end);
}

describe('i18n shell namespace coverage', () => {
  it('includes dashboard namespace on all portal shells', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');
    const app = getArrayBlock(source, 'APP_NAMESPACES');
    const agent = getArrayBlock(source, 'AGENT_NAMESPACES');
    const staff = getArrayBlock(source, 'STAFF_NAMESPACES');
    const admin = getArrayBlock(source, 'ADMIN_NAMESPACES');

    expect(app).toContain("'dashboard'");
    expect(agent).toContain("'dashboard'");
    expect(staff).toContain("'dashboard'");
    expect(admin).toContain("'dashboard'");
  });

  it('gives every sponsor portal its sponsor client catalogs', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');

    expect(getArrayBlock(source, 'AGENT_NAMESPACES')).toContain("'sponsors'");
    for (const portal of ['STAFF_NAMESPACES', 'ADMIN_NAMESPACES']) {
      expect(getArrayBlock(source, portal)).toContain("'sponsors'");
      expect(getArrayBlock(source, portal)).toContain("'sponsorTasks'");
    }
  });

  it('includes claims-tracking on staff shells that render claim detail status copy', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');
    const staff = getArrayBlock(source, 'STAFF_NAMESPACES');

    expect(staff).toContain("'claims-tracking'");
  });

  it('includes claims-tracking on admin shells that render branch pipeline statuses', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');
    const admin = getArrayBlock(source, 'ADMIN_NAMESPACES');

    expect(admin).toContain("'claims-tracking'");
  });

  it('includes settings on the staff and admin shells that render account settings', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');

    expect(getArrayBlock(source, 'STAFF_NAMESPACES')).toContain("'settings'");
    expect(getArrayBlock(source, 'ADMIN_NAMESPACES')).toContain("'settings'");
  });

  it('includes freeStart on the home shell loader', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');
    const allNamespaces = getArrayBlock(source, 'MESSAGE_NAMESPACES');
    const home = getArrayBlock(source, 'HOME_NAMESPACES');

    expect(allNamespaces).toContain("'freeStart'");
    expect(allNamespaces).toContain("'freeStartResult'");
    expect(allNamespaces).toContain("'freeStartResultEvidence'");
    expect(home).toContain("'freeStart'");
  });

  it('merges the split successful result into the Free Start namespace', async () => {
    const messages = await loadMessagesForNamespaces('en', [
      'freeStart',
      'freeStartResult',
      'freeStartResultEvidence',
    ]);

    expect(messages).toHaveProperty('freeStart.result.heading');
    expect(messages).toHaveProperty('freeStart.result.evidence.items.property_photos.name');
  });

  it('loads the injury journey only on the public home shell', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');
    const allNamespaces = getArrayBlock(source, 'MESSAGE_NAMESPACES');
    const home = getArrayBlock(source, 'HOME_NAMESPACES');

    expect(allNamespaces).toContain("'injuryJourney'");
    expect(home).toContain("'injuryJourney'");
  });

  it('loads the flight journey only on the public home shell', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'messages.ts'), 'utf8');
    const allNamespaces = getArrayBlock(source, 'MESSAGE_NAMESPACES');
    const home = getArrayBlock(source, 'HOME_NAMESPACES');

    expect(allNamespaces).toContain("'flightJourney'");
    expect(home).toContain("'flightJourney'");
  });

  it('can load only the namespaces a standalone route needs', async () => {
    const messages = await loadMessagesForNamespaces('mk', ['claims-tracking']);

    expect(messages).toHaveProperty('claims-tracking');
    expect(messages['claims-tracking']).toMatchObject({
      tracking: {
        public: {
          title: expect.any(String),
        },
      },
    });
    expect(messages).not.toHaveProperty('about');
  });

  it.each(['sq', 'mk', 'sr', 'de'])(
    'gives the staff import screen its own complete %s copy',
    locale => {
      const leaves = (value: unknown, path = ''): [string, string][] =>
        typeof value === 'string'
          ? [[path, value]]
          : Object.entries(value as object).flatMap(([key, child]) =>
              leaves(child, `${path}.${key}`)
            );
      // Read the files directly: the loader fills a missing key from English and would hide it.
      const copyOf = (name: string) =>
        leaves(
          JSON.parse(
            fs.readFileSync(path.resolve(__dirname, `../messages/${name}/sponsors.json`), 'utf8')
          ).sponsors.memberImportStaff
        );
      const [english, translated] = [copyOf('en'), copyOf(locale)];
      const variables = (text: string) => (text.match(/\{\w+\}/gu) ?? []).sort();
      expect(translated.map(([key]) => key)).toEqual(english.map(([key]) => key));
      for (const [index, [key, text]] of translated.entries()) {
        expect(text, key).not.toBe(english[index][1]);
        expect(variables(text), key).toEqual(variables(english[index][1]));
      }
    }
  );

  it.each([
    ['en', /decision|await/iu],
    ['sq', /vendim|miratim/iu],
    ['mk', /одлук|чека/iu],
    ['sr', /odluk|čeka/iu],
    ['de', /Entscheidung|wartet/iu],
  ])('keeps the recorded import text neutral about its decision in %s', async (locale, claim) => {
    // A recovered list can already be approved, rejected or revoked; the status line says which.
    const { sponsors } = await loadMessagesForNamespaces(locale, ['sponsors']);
    const copy = sponsors.memberImportStaff;
    expect(copy.result.recorded.text).not.toMatch(claim);
    expect(copy.status.pending).toMatch(claim);
  });

  it.each([
    ['en', 'The result could not be confirmed.', /connection|network/iu],
    ['sq', 'Rezultati nuk mund të konfirmohej.', /lidhj|rrjet/iu],
    ['mk', 'Исходот не можеше да се потврди.', /врска|мрежа/iu],
    ['sr', 'Ishod nije mogao da se potvrdi.', /veza|mrež/iu],
    ['de', 'Das Ergebnis konnte nicht bestätigt werden.', /Verbindung|Netz/iu],
  ])(
    'explains an unknown import answer without naming a cause in %s',
    async (locale, said, cause) => {
      // The server delivers this answer too, so nothing is known about the connection.
      const { sponsors } = await loadMessagesForNamespaces(locale, ['sponsors']);
      for (const text of [
        sponsors.memberImportStaff.result.unknown.text,
        sponsors.memberImportReview.open.unknown.text,
      ]) {
        expect(text.startsWith(said), text).toBe(true);
        expect(text).not.toMatch(cause);
      }
    }
  );

  // The button forms decided for the prototype R5.3, which is the reference of both screens.
  it.each([
    [
      'sq',
      [
        'Dorëzoni për miratim',
        'Kontrolloni rezultatin',
        'Kthejeni për korrigjim',
        'Miratoni listën',
      ],
    ],
    [
      'mk',
      [
        'Поднесете за одобрување',
        'Проверете го исходот',
        'Вратете ја за исправка',
        'Одобрете ја листата',
      ],
    ],
  ])('names the import actions in %s as the prototype does', async (locale, forms) => {
    const { sponsors } = await loadMessagesForNamespaces(locale, ['sponsors']);
    const { memberImportStaff: staff, memberImportReview: review } = sponsors;
    expect([staff.submit, staff.checkOutcome, review.return, review.approve]).toEqual(forms);
    expect([review.open.checkOutcome, review.dialog.return, review.dialog.approve]).toEqual(
      forms.slice(1)
    );
  });

  it.each([
    [
      'sq',
      /"(?:Kontrollo|Dorëzo|Mirato|Kthe|Konfirmo|Rinovo|Shqyrto|Hape|Anulo|Mbyll)(?!\p{L})[^"]*"/gu,
    ],
    [
      'mk',
      /"(?:Провери|Поднеси|Одобри|Врати|Потврди|Обнови|Прегледај|Отвори|Откажи|Затвори|Продолжи)(?!\p{L})[^"]*"/gu,
    ],
    [
      'sr',
      /"(?:Proveri|Podnesi|Odobri|Vrati|Potvrdi|Obnovi|Pregledaj|Otvori|Otkaži|Zatvori|Nastavi)(?!\p{L})[^"]*"/gu,
    ],
  ])('addresses the person formally on both import screens in %s', async (locale, informal) => {
    const { sponsors } = await loadMessagesForNamespaces(locale, ['sponsors']);
    const copy = JSON.stringify([sponsors.memberImportStaff, sponsors.memberImportReview]);
    const found = copy.match(informal);
    expect(found ?? []).toEqual([]);
  });
});
