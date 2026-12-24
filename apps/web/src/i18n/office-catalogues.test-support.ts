import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function keysUnder(prefix: string, ...keys: string[]) {
  return keys.map(key => `${prefix}.${key}`);
}

// Read raw JSON so a missing translation cannot pass via the default locale.
const MESSAGES = path.resolve(__dirname, '../messages');

function readPath(source: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], source);
}

// Every key that has no non-blank text in this locale; a missing catalogue file is listed too.
export function missingOfficeTranslations(
  locale: string,
  officeCatalogueKeys: Record<string, readonly string[]>
) {
  return Object.entries(officeCatalogueKeys).flatMap(([file, keys]) => {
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
