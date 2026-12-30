import { getRequestConfig } from 'next-intl/server';
import { headers } from 'next/headers';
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

async function actionPageLocale(): Promise<string | undefined> {
  const requestHeaders = await headers();
  // A client-supplied next-action header can only change the language of its own route response.
  if (!requestHeaders.get('next-action')) return undefined;

  const referer = requestHeaders.get('referer');
  if (!referer || /[,#\s\\]/.test(referer)) return undefined;

  const page = URL.parse(referer);
  if (
    !page ||
    page.href !== referer ||
    page.username ||
    page.password ||
    page.origin !== requestHeaders.get('origin') ||
    page.host !== requestHeaders.get('host')
  ) {
    return undefined;
  }

  const segment = page.pathname.split('/')[1];
  return routing.locales.find(locale => locale === segment);
}

export default getRequestConfig(async params => {
  // next-intl's requestLocale getter already reads headers when no locale was recorded.
  const candidate =
    params.locale ??
    (await routeLocale()) ??
    (await params.requestLocale) ??
    (await actionPageLocale());
  const locale = routing.locales.find(locale => locale === candidate) ?? routing.defaultLocale;
  const strict = isStrictI18n();

  return {
    locale,
    timeZone: PILOT_TIME_ZONE,
    messages: await loadAllMessages(locale, { strict }),
    onError: onIntlError,
    getMessageFallback: getIntlMessageFallback,
  };
});
