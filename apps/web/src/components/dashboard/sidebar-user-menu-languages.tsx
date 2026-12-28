'use client';

import type { AppLocale } from '@/i18n/locales';
import { cn } from '@/lib/utils';
import {
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@interdomestik/ui';
import { Check, Globe } from 'lucide-react';
import { useTranslations } from 'next-intl';

const LANGUAGES = [
  { locale: 'en', flag: '🇬🇧', name: 'English' },
  { locale: 'sq', flag: '🇦🇱', name: 'Shqip' },
  { locale: 'mk', flag: '🇲🇰', name: 'Македонски' },
  { locale: 'sr', flag: '🇷🇸', name: 'Srpski' },
  { locale: 'de', flag: '🇩🇪', name: 'Deutsch' },
] as const satisfies readonly { locale: AppLocale; flag: string; name: string }[];

/** The languages named first keep their order; the others follow in theirs. */
const rank = (first: readonly AppLocale[], locale: AppLocale) =>
  first.includes(locale) ? first.indexOf(locale) : first.length;

/** The five languages of the account menu. */
export function SidebarUserMenuLanguages({
  locale,
  firstLocales,
  menuClassName,
  theme,
  onChoose,
}: Readonly<{
  locale: string;
  firstLocales: readonly AppLocale[];
  menuClassName?: string;
  theme?: string;
  onChoose: (locale: AppLocale) => unknown;
}>) {
  const t = useTranslations('nav');
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="cursor-pointer">
        <Globe className="mr-2 h-4 w-4" />
        <span>{t('language')}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent
          data-wp18-theme={theme}
          className={cn('[&_[role=menuitem]]:min-h-11', menuClassName)}
        >
          {[...LANGUAGES]
            .sort((a, b) => rank(firstLocales, a.locale) - rank(firstLocales, b.locale))
            .map(({ locale: option, flag, name }) => (
              <DropdownMenuItem
                key={option}
                onClick={() => onChoose(option)}
                className="cursor-pointer"
              >
                <span className="mr-2">{flag}</span> {name}
                {locale === option && <Check className="ml-auto h-4 w-4" />}
              </DropdownMenuItem>
            ))}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}
