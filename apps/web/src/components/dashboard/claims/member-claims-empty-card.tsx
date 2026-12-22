'use client';

import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { useLocale, useTranslations } from 'next-intl';
import { CARD, PAGE_LINK, PRIMARY_CONTROL } from './member-claims-table-styles';
import type { useMemberClaimsListState } from './member-claims-table-state';

type MemberClaimsEmptyCardProps = Readonly<{
  effectivePage: number;
  getPageLinkProps: ReturnType<typeof useMemberClaimsListState>['getPageLinkProps'];
  guidanceId: string;
  hasFilters: boolean;
  keepsEmptyPage: boolean;
  newCaseHref: string;
  newCaseLabel?: string;
  pageEmptyMessage: string | undefined;
  showsSettledEmpty: boolean;
  watchControl: (control: HTMLElement | null) => (() => void) | undefined;
}>;

/** The settled empty state, or the retained empty later page whose only action opens page one. */
export function MemberClaimsEmptyCard({
  effectivePage,
  getPageLinkProps,
  guidanceId,
  hasFilters,
  keepsEmptyPage,
  newCaseHref,
  newCaseLabel,
  pageEmptyMessage,
  showsSettledEmpty,
  watchControl,
}: MemberClaimsEmptyCardProps) {
  const locale = useLocale();
  const t = useTranslations('claims');
  const tCommon = useTranslations('common');
  // The empty later page's only action opens page one, not the page before it; say so once settled.
  const showsPageOneGuidance = Boolean(pageEmptyMessage) && !keepsEmptyPage;
  return (
    <div
      className={`${CARD} space-y-4 p-5 sm:p-6`}
      data-testid={showsSettledEmpty ? 'member-claims-empty' : undefined}
    >
      <div className="space-y-2">
        <h3 className="text-lg font-semibold">{pageEmptyMessage ?? t('empty.title')}</h3>
        {!pageEmptyMessage && (
          <output className="block max-w-prose text-sm leading-6 text-foreground/70">
            {t(hasFilters ? 'empty.filtered' : 'empty.description')}
          </output>
        )}
        {showsPageOneGuidance && (
          <p className="max-w-prose text-sm leading-6 text-foreground/70" id={guidanceId}>
            {t('memberList.pageEmptyReturn', {
              filtered: hasFilters ? 'yes' : 'no',
              page: formatNumber(1, locale) ?? '',
            })}
          </p>
        )}
      </div>
      {pageEmptyMessage && (
        <Link
          {...getPageLinkProps(1)}
          aria-describedby={showsPageOneGuidance ? guidanceId : undefined}
          className={PAGE_LINK}
          ref={watchControl}
        >
          {tCommon('previous')}
        </Link>
      )}
      {showsSettledEmpty && effectivePage === 1 && !hasFilters && (
        <Link className={`${PRIMARY_CONTROL} hover:underline`} href={newCaseHref}>
          {newCaseLabel ?? t('empty.createFirst')}
        </Link>
      )}
    </div>
  );
}
