import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';

export function keysUnder(prefix: string, ...keys: string[]) {
  return keys.map(key => `${prefix}.${key}`);
}

// Read raw JSON so a missing translation cannot pass via the default locale.
const MESSAGES = path.resolve(__dirname, '../messages');

export function checkOfficeCatalogues(
  scope: string,
  officeCatalogueKeys: Record<string, readonly string[]>
) {
  describe(scope, () => {
    it.each(LOCALES)('contains every required office translation in %s', locale => {
      for (const [file, keys] of Object.entries(officeCatalogueKeys)) {
        const catalogue = path.join(MESSAGES, locale, file);
        expect(existsSync(catalogue), `${locale}/${file}`).toBe(true);
        const loaded: unknown = JSON.parse(readFileSync(catalogue, 'utf8'));
        for (const key of keys) {
          expect(loaded, `${locale}/${file}: ${key}`).toHaveProperty(
            key,
            expect.stringMatching(/\S/)
          );
        }
      }
    });
  });
}
