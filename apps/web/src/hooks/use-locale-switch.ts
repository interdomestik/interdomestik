'use client';

import { rememberOpenSheet } from '@/components/shell/frame-sheet-language';
import { useSavePreferredLocale } from '@/hooks/use-save-preferred-locale';
import type { AppLocale } from '@/i18n/locales';
import { usePathname, useRouter } from '@/i18n/routing';

function localeSwitchHref(
  pathname: string,
  search: string,
  retainedQueryKeys: readonly string[]
): string {
  if (retainedQueryKeys.length === 0) return pathname;

  const retainedKeys = new Set(retainedQueryKeys);
  const retainedParams = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(search)) {
    if (retainedKeys.has(key)) retainedParams.append(key, value);
  }

  const query = retainedParams.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Saves the preferred locale, then reopens the current page in it; a failed save stays here. */
export function useLocaleSwitch(retainedQueryKeys: readonly string[]) {
  const pathname = usePathname();
  const router = useRouter();
  const saveLocale = useSavePreferredLocale();

  return async (nextLocale: AppLocale) => {
    const href = localeSwitchHref(pathname, window.location.search, retainedQueryKeys);
    if ((await saveLocale(nextLocale)) === 'failed') return;
    rememberOpenSheet(nextLocale);
    router.replace(href, { locale: nextLocale });
  };
}
