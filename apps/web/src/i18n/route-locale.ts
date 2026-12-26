import { setRequestLocale } from 'next-intl/server';
import { locale as rootLocale } from 'next/root-params';
import { DEFAULT_LOCALE, LOCALES, type AppLocale } from './locales';

/**
 * The language of the address, for a not-found page. Next.js draws it beside the page and often
 * before the layout has recorded its language; next-intl keeps the first answer for the whole
 * request, so an unnamed call here would turn the page itself into the default language.
 * Name the answer in every next-intl call that follows. It is also recorded, as the layouts do, for
 * what asks without naming it: the localized Link does so on the server.
 */
export async function routeLocale(): Promise<AppLocale> {
  const segment = await rootLocale();
  const locale = LOCALES.find(known => known === segment) ?? DEFAULT_LOCALE;
  setRequestLocale(locale);
  return locale;
}
