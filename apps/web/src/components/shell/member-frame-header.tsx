'use client';

import { useLocaleSwitch } from '@/hooks/use-locale-switch';
import { Link } from '@/i18n/routing';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import styles from './member-frame.module.css';

/** The approved WP-18 mark with the product name; the name is always visible text. */
export function MemberFrameBrand({
  href = '/member',
  audienceName,
}: Readonly<{ href?: string; audienceName?: string }>): ReactNode {
  return (
    <>
      <Link href={href} className={styles.brand}>
        <svg aria-hidden="true" fill="none" viewBox="0 0 32 32">
          <path
            d="M9.8 4.6C5.7 7.3 3.6 11.3 3.6 16s2.1 8.7 6.2 11.4M22.2 4.6c4.1 2.7 6.2 6.7 6.2 11.4s-2.1 8.7-6.2 11.4"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="3.3"
          />
          <circle cx="16" cy="9.4" fill="currentColor" r="2.55" />
          <rect fill="currentColor" height="11" rx="2.2" width="4.4" x="13.8" y="14" />
        </svg>
        Interdomestik
      </Link>
      {audienceName && (
        <span data-role-shell-audience="" className={`${styles.audience} max-[360px]:sr-only`}>
          {audienceName}
        </span>
      )}
    </>
  );
}

const CHOICES = [
  { locale: 'sq', short: 'SQ', name: 'SQ · Shqip' },
  { locale: 'mk', short: 'МК', name: 'МК · Македонски' },
] as const;

/** The prototype's two languages; the account menu keeps all five. */
export function MemberFrameLanguages({
  retainedLocaleQueryKeys = [],
}: Readonly<{ retainedLocaleQueryKeys?: readonly string[] }>): ReactNode {
  const t = useTranslations('nav');
  const current = useLocale();
  const switchLocale = useLocaleSwitch(retainedLocaleQueryKeys);

  return (
    <fieldset aria-label={t('language')} className={styles.languages}>
      {CHOICES.map(({ locale, short, name }) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          aria-label={name}
          aria-pressed={locale === current}
          onClick={() => {
            if (locale !== current) void switchLocale(locale);
          }}
        >
          {short}
        </button>
      ))}
    </fieldset>
  );
}
