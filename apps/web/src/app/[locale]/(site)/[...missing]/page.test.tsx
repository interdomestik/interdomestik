import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'next-intl';
import mkCommon from '@/messages/mk/common.json';
import SiteNotFound from '../not-found';
import MissingPage from './page';

vi.unmock('next-intl');
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
}));
vi.mock('next/root-params', () => ({ locale: () => Promise.resolve('mk') }));
vi.mock('next-intl/server', () => ({
  setRequestLocale: () => undefined,
  getTranslations: ({ locale, namespace }: { locale: string; namespace: 'common.notFound' }) =>
    locale === 'mk'
      ? Promise.resolve(createTranslator({ locale, messages: mkCommon, namespace }))
      : Promise.reject(new Error('the language of the address is not named')),
}));

describe('an unknown address under a language', () => {
  it('answers not found at once, before anything can be streamed', () => {
    expect(() => MissingPage()).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('is named in the language of the address and leads to its home', async () => {
    const html = renderToStaticMarkup(await SiteNotFound());
    expect(html).toContain(mkCommon.common.notFound.title);
    expect(html).toContain('href="/mk"');
    expect(html).toContain('data-not-found-scope="locale-not-found"');
  });
});
