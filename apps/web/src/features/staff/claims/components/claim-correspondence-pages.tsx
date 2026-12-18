'use client';

import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { useLocale, useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';

export type AdminCorrespondenceQuery = Readonly<{
  documentsAfter?: string;
  staffAfter?: string;
  staffSearch?: string;
}>;

// Only a plain primary click or keyboard Enter navigates this tab; modified or other-button clicks
// open elsewhere and must not leave a pending activation behind.
function activatesInPlace(event: MouseEvent<HTMLAnchorElement>) {
  return (
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export function RegisterPages({
  claimId,
  page,
  pages,
  evidencePage,
  adminQuery,
  onActivate,
}: Readonly<{
  claimId: string;
  page: number;
  pages: number;
  evidencePage: number;
  adminQuery?: AdminCorrespondenceQuery;
  /** Called when a paging link navigates this tab, so the register can recover focus on arrival. */
  onActivate: () => void;
}>) {
  const t = useTranslations('staff-correspondence.list');
  const locale = useLocale();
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

  const linkClass =
    'inline-flex min-h-11 items-center rounded px-1 underline focus-visible:outline-2 focus-visible:outline-offset-2';
  return (
    <nav aria-label={t('pages')} className="flex flex-wrap items-center gap-3 text-sm">
      {previous >= 1 && (
        <Link
          href={href(previous)}
          prefetch={false}
          scroll={false}
          className={linkClass}
          onClick={event => activatesInPlace(event) && onActivate()}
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
          onClick={event => activatesInPlace(event) && onActivate()}
        >
          {t('next')}
        </Link>
      )}
    </nav>
  );
}
