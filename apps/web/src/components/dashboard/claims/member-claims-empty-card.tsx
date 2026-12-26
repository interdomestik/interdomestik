'use client';

import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { StateBlock } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { PAGE_LINK, STATE_PANEL } from './member-claims-table-styles';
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
  const description = showsPageOneGuidance ? (
    <p id={guidanceId}>
      {t('memberList.pageEmptyReturn', {
        filtered: hasFilters ? 'yes' : 'no',
        page: formatNumber(1, locale) ?? '',
      })}
    </p>
  ) : null;
  const canStart = showsSettledEmpty && effectivePage === 1 && !hasFilters;

  return (
    <div
      className={STATE_PANEL}
      data-testid={showsSettledEmpty ? 'member-claims-empty' : undefined}
    >
      <StateBlock
        kind="empty"
        title={pageEmptyMessage ?? t('empty.title')}
        description={
          pageEmptyMessage ? (
            description
          ) : (
            <output>{t(hasFilters ? 'empty.filtered' : 'empty.description')}</output>
          )
        }
        action={
          pageEmptyMessage ? (
            <Link
              {...getPageLinkProps(1)}
              aria-describedby={showsPageOneGuidance ? guidanceId : undefined}
              className={PAGE_LINK}
              ref={watchControl}
            >
              {tCommon('previous')}
            </Link>
          ) : canStart ? (
            <Link className={PAGE_LINK} href={newCaseHref}>
              {newCaseLabel ?? t('empty.createFirst')}
            </Link>
          ) : null
        }
      />
    </div>
  );
}
