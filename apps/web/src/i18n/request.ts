import { getRequestConfig } from 'next-intl/server';
import { unstable_rethrow } from 'next/navigation';
import * as rootParams from 'next/root-params';
import { getIntlMessageFallback, isStrictI18n, onIntlError } from './error-handling';
import { loadAllMessages } from './messages';
import { routing } from './routing';
import { PILOT_TIME_ZONE } from '@/lib/utils/date';

/**
 * The `[locale]` segment of the route being rendered. A not-found page and a page rendered alone by
 * a client navigation run before or without setRequestLocale, so the route itself has to answer.
 * Server actions and route handlers have no root parameters.
 */
async function routeLocale(): Promise<string | undefined> {
  try {
    return await rootParams.locale();
  } catch (error) {
    unstable_rethrow(error);
    return undefined;
  }
}

export default getRequestConfig(async ({ locale: named, requestLocale }) => {
  // A locale named by the caller wins; then the route's; then what setRequestLocale recorded.
  let locale = named ?? (await routeLocale()) ?? (await requestLocale);

  // Ensure that a valid locale is used
  if (!locale || !routing.locales.includes(locale as (typeof routing.locales)[number])) {
    locale = routing.defaultLocale;
  }

  const strict = isStrictI18n();

  return {
    locale,
    timeZone: PILOT_TIME_ZONE,
    messages: await loadAllMessages(locale, { strict }),
    onError: onIntlError,
    getMessageFallback: getIntlMessageFallback,
  };
});
