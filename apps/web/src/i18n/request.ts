import { getRequestConfig } from 'next-intl/server';
import { actionAsyncStorage } from 'next/dist/server/app-render/action-async-storage.external';
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external';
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
  // Route handlers can receive action-shaped requests too. Use Next's execution context.
  const action = actionAsyncStorage.getStore();
  if (!action?.isAction || action.isAppRoute) return undefined;
  if (workUnitAsyncStorage.getStore()?.phase !== 'action') return undefined;

  const requestHeaders = await headers();
  // Next's action fetch posts to the page URL. The browser's same-origin Referer retains its path.
  const referer = requestHeaders.get('referer');
  const host = requestHeaders.get('host');
  const protocol = requestHeaders.get('x-forwarded-proto');
  if (!referer || !host || (protocol !== 'http' && protocol !== 'https')) return undefined;
  if (/[,#\s\\]/.test(referer)) return undefined;

  const page = URL.parse(referer);
  if (
    !page ||
    page.href !== referer ||
    page.username ||
    page.password ||
    page.origin !== requestHeaders.get('origin') ||
    page.origin !== `${protocol}://${host.toLowerCase()}`
  ) {
    return undefined;
  }

  const segment = page.pathname.split('/')[1];
  return routing.locales.find(locale => locale === segment);
}

export default getRequestConfig(async ({ locale: named, requestLocale }) => {
  // A locale named by the caller wins; then the route's; then what setRequestLocale recorded.
  let locale =
    named ?? (await routeLocale()) ?? (await requestLocale) ?? (await actionPageLocale());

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
