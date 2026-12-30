import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import LocaleError from './[locale]/error';
import LocaleNotFound from './[locale]/not-found';

vi.unmock('next-intl');
const state = vi.hoisted(() => ({ locale: 'sq', t: (key: string) => key }));
vi.mock('next/root-params', () => ({ locale: () => Promise.resolve(state.locale) }));
vi.mock('next-intl/server', () => ({
  setRequestLocale: () => undefined,
  getTranslations: ({ locale }: { locale: string }) => {
    if (locale !== state.locale) throw new Error('the language of the address is not named');
    return state.t;
  },
}));
const catalogs = import.meta.glob('../messages/*/common.json', { eager: true, import: 'default' });

describe('localized not-found page', () => {
  it.each(LOCALES)('renders branded %s copy and a localized home link', async locale => {
    state.locale = locale;
    const messages = catalogs[`../messages/${locale}/common.json`] as Parameters<
      typeof createTranslator
    >[0]['messages'];
    state.t = createTranslator({ locale, messages, namespace: 'common.notFound' });
    const html = renderToStaticMarkup(await LocaleNotFound());
    expect(html).toContain('Interdomestik');
    expect(html).toContain(state.t('title'));
    expect(html).toContain(state.t('backHome'));
    expect(html).toContain(`href="/${locale}"`);
    expect(html).toContain('data-not-found-scope="locale-not-found"');
    expect(html).not.toMatch(/\(Locale\)|\(Root\)|Admin 404/);
  });

  it('is told apart from the error boundary by its scope, not by the shared marker', () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="sq" messages={{}}>
        <LocaleError error={new Error('synthetic')} reset={() => undefined} />
      </NextIntlClientProvider>
    );
    expect(html).toContain('data-testid="not-found-page"');
    expect(html).not.toContain('data-not-found-scope');
  });
});
