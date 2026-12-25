import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';
import requiredKeys from '../../../../scripts/ci/office-catalogue-keys.json';

// Read raw JSON so a missing translation cannot pass via the default locale.
const MESSAGES = path.resolve(__dirname, '../messages');
const lists = Object.entries(requiredKeys as Record<string, string[]>);

function readPath(source: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], source);
}

// Every key that has no non-blank text in this locale; a missing catalogue file is listed too.
function missingTranslations(locale: string) {
  return lists.flatMap(([file, keys]) => {
    const catalogue = path.join(MESSAGES, locale, file);
    if (!existsSync(catalogue)) return [`${locale}/${file}`];
    const loaded: unknown = JSON.parse(readFileSync(catalogue, 'utf8'));
    return keys
      .filter(key => {
        const value = readPath(loaded, key);
        return typeof value !== 'string' || !/\S/.test(value);
      })
      .map(key => `${locale}/${file}: ${key}`);
  });
}

describe('office page catalogues', () => {
  it('has a list of required keys for every catalogue it names', () => {
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.filter(([, keys]) => keys.length === 0)).toEqual([]);
  });

  it.each(LOCALES)('contains every required office translation in %s', locale => {
    expect(missingTranslations(locale)).toEqual([]);
  });
});
