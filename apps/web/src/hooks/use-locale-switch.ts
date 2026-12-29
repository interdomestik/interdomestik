'use client';

import { rememberOpenSheet } from '@/components/shell/frame-sheet-language';
import { useSavePreferredLocale } from '@/hooks/use-save-preferred-locale';
import type { AppLocale } from '@/i18n/locales';
import { usePathname, useRouter } from '@/i18n/routing';
import { localeSwitchHref, type LocaleQueryRetention } from '@/lib/locale-switch-href';
import { useLocale } from 'next-intl';

/** Saves the preferred locale, then reopens the current page in it; a failed save stays here. */
export function useLocaleSwitch(retainedQueryKeys: LocaleQueryRetention) {
  const pathname = usePathname();
  const router = useRouter();
  const locale = useLocale();
  const saveLocale = useSavePreferredLocale();

  return async (nextLocale: AppLocale) => {
    const href = localeSwitchHref(pathname, window.location.search, retainedQueryKeys);
    if ((await saveLocale(nextLocale)) === 'failed') return;
    // The current language builds no new page, so an open sheet just stays.
    if (nextLocale !== locale) rememberOpenSheet(nextLocale);
    router.replace(href, { locale: nextLocale });
  };
}
