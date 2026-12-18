'use client';

import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

export type AdminCorrespondenceQuery = Readonly<{
  documentsAfter?: string;
  staffAfter?: string;
  staffSearch?: string;
}>;

export function RegisterPages({
  claimId,
  page,
  pages,
  evidencePage,
  adminQuery,
}: Readonly<{
  claimId: string;
  page: number;
  pages: number;
  evidencePage: number;
  adminQuery?: AdminCorrespondenceQuery;
}>) {
  const t = useTranslations('staff-correspondence.list');
  const locale = useLocale();
  const nav = useRef<HTMLElement>(null);
  // The page a paging link was activated from; consumed once the next page renders.
  const activatedFrom = useRef<number | null>(null);
  const href = (target: number) => {
    const pathname = `/${adminQuery ? 'admin' : 'staff'}/claims/${encodeURIComponent(claimId)}`;
    const query = new URLSearchParams({ correspondencePage: String(target) });
    for (const [key, value] of Object.entries(adminQuery ?? {})) {
      if (value) query.set(key, value);
    }
    if (evidencePage > 1) query.set('evidencePage', String(evidencePage));
    return `${pathname}?${query}`;
  };
  // An out-of-range URL page leads back to the real last page, never to another missing one.
  const previous = Math.min(page - 1, pages);

  useEffect(() => {
    const from = activatedFrom.current;
    if (from === null || from === page) return;
    activatedFrom.current = null;
    // At either end the activated link is gone; move focus to the surviving one instead of the body.
    const active = document.activeElement;
    if (active && active !== document.body && document.contains(active)) return;
    nav.current?.querySelector<HTMLElement>('a[href]')?.focus();
  }, [page]);

  const remember = () => {
    activatedFrom.current = page;
  };
  const linkClass =
    'inline-flex min-h-11 items-center rounded px-1 underline focus-visible:outline-2 focus-visible:outline-offset-2';
  return (
    <nav ref={nav} aria-label={t('pages')} className="flex flex-wrap items-center gap-3 text-sm">
      {previous >= 1 && (
        <Link
          href={href(previous)}
          prefetch={false}
          scroll={false}
          className={linkClass}
          onClick={remember}
        >
          {t('previous')}
        </Link>
      )}
      <span aria-current="page">
        {t('position', {
          page: formatNumber(page, locale) ?? '',
          pages: formatNumber(pages, locale) ?? '',
        })}
      </span>
      {page < pages && (
        <Link
          href={href(page + 1)}
          prefetch={false}
          scroll={false}
          className={linkClass}
          onClick={remember}
        >
          {t('next')}
        </Link>
      )}
    </nav>
  );
}
