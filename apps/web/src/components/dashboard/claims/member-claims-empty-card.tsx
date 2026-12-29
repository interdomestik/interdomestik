import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { StateBlock } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import { MemberClaimsPageLink } from './member-claims-page-link';
import { PAGE_LINK, STATE_PANEL } from './member-claims-table-styles';

export function MemberClaimsEmptyCard({
  hasFilters,
  newCaseHref,
  newCaseLabel,
  pageOneHref,
}: Readonly<{
  hasFilters: boolean;
  newCaseHref: string;
  newCaseLabel?: string;
  pageOneHref?: string;
}>) {
  const locale = useLocale();
  const t = useTranslations('claims');
  const tCommon = useTranslations('common');
  const guidanceId = useId();
  let action = null;
  if (pageOneHref) {
    action = (
      <MemberClaimsPageLink href={pageOneHref} describedBy={guidanceId}>
        {tCommon('previous')}
      </MemberClaimsPageLink>
    );
  } else if (!hasFilters && !newCaseLabel) {
    action = (
      <Link className={PAGE_LINK} href={newCaseHref}>
        {t('empty.createFirst')}
      </Link>
    );
  }

  return (
    <div className={STATE_PANEL} data-testid="member-claims-empty">
      <StateBlock
        kind="empty"
        title={pageOneHref ? t('memberList.pageEmpty') : t('empty.title')}
        description={
          pageOneHref ? (
            <p id={guidanceId}>
              {t('memberList.pageEmptyReturn', {
                filtered: hasFilters ? 'yes' : 'no',
                page: formatNumber(1, locale) ?? '',
              })}
            </p>
          ) : (
            <output>{t(hasFilters ? 'empty.filtered' : 'empty.description')}</output>
          )
        }
        action={action}
      />
    </div>
  );
}
