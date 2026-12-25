import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const root = vi.hoisted(() => ({ locale: vi.fn(), record: vi.fn() }));
vi.mock('next/root-params', () => ({ locale: root.locale }));
vi.mock('next-intl/server', () => ({ setRequestLocale: root.record }));

import { routeLocale } from './route-locale';

describe('language of the address', () => {
  beforeEach(() => {
    root.locale.mockReset();
    root.record.mockReset();
  });

  it.each(['sq', 'en', 'sr', 'mk', 'de'])(
    'answers with the segment %s and records it for the localized Link',
    async segment => {
      root.locale.mockResolvedValue(segment);
      await expect(routeLocale()).resolves.toBe(segment);
      expect(root.record).toHaveBeenCalledExactlyOnceWith(segment);
    }
  );

  it.each(['xx', 'MK', '', undefined])('falls back to the default for %s', async segment => {
    root.locale.mockResolvedValue(segment);
    await expect(routeLocale()).resolves.toBe('sq');
    expect(root.record).toHaveBeenCalledExactlyOnceWith('sq');
  });

  it('is named where a not-found page under a language reads texts or the language', () => {
    const src = path.resolve(import.meta.dirname, '..');
    const pages = readdirSync(path.join(src, 'app/[locale]'), { recursive: true, encoding: 'utf8' })
      .filter(file => path.basename(file) === 'not-found.tsx')
      .map(file => path.join('app/[locale]', file));
    expect(pages.length).toBeGreaterThan(3);
    const unnamed = [...pages, 'components/localized-not-found.tsx'].filter(file =>
      /\bgetLocale\(|\bgetTranslations\((?!\{ locale,)|\bgetMessages\((?!\{ locale)/u.test(
        readFileSync(path.join(src, file), 'utf8')
      )
    );
    expect(unnamed).toEqual([]);
  });
});
