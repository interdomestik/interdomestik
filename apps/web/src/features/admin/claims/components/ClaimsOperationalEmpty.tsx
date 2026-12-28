'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import { CaseListState } from '@/components/office/case-list-state';
import { Link } from '@/i18n/routing';

import { isCaseListFiltered } from '../lib/case-list-filters';

export function ClaimsOperationalEmpty() {
  const t = useTranslations('admin.claims_page');
  const searchParams = useSearchParams();
  const isFiltered = isCaseListFiltered(searchParams);

  return (
    <CaseListState
      testId="ops-table-empty"
      kind="empty"
      title={t(isFiltered ? 'table.empty_state' : 'case_list.empty')}
      description={t(isFiltered ? 'case_list.filtered_hint' : 'case_list.empty_hint')}
      action={
        isFiltered && (
          <Button asChild variant="outline">
            <Link href="/admin/claims">{t('case_list.clear_filters')}</Link>
          </Button>
        )
      }
    />
  );
}
