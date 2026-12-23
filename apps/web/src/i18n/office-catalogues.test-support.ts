import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';

export function keysUnder(prefix: string, ...keys: string[]) {
  return keys.map(key => `${prefix}.${key}`);
}

// Load raw JSON so a missing translation cannot pass via the default locale.
const catalogues = import.meta.glob<unknown>('../messages/*/*.json', { import: 'default' });

export function checkOfficeCatalogues(
  scope: string,
  officeCatalogueKeys: Record<string, readonly string[]>
) {
  describe(scope, () => {
    it.each(LOCALES)('contains every required office translation in %s', async locale => {
      const required = Object.entries(officeCatalogueKeys).map(([file, keys]) => {
        const path = `../messages/${locale}/${file}`;
        expect(catalogues[path], path).toBeDefined();
        return { keys, path, read: catalogues[path] };
      });
      const loaded = await Promise.all(required.map(({ read }) => read()));
      required.forEach(({ keys, path }, index) => {
        for (const key of keys) {
          expect(loaded[index], `${path}: ${key}`).toHaveProperty(key, expect.stringMatching(/\S/));
        }
      });
    });
  });
}
