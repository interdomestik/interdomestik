'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import { CaseListState } from '@/components/office/case-list-state';
import { CaseTable } from '@/components/office/case-table';
import { Link } from '@/i18n/routing';

import { isCaseListFiltered } from '../lib/case-list-filters';
import { groupCases } from '../lib/case-turn';
import type { ClaimOperationalRow } from '../types';
import { CaseTableRow } from './CaseTableRow';

function NoCases() {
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

/** The cases of one page, grouped by who acts now. */
export function ClaimsOperationalList({ claims }: Readonly<{ claims: ClaimOperationalRow[] }>) {
  const t = useTranslations('admin.claims_page');
  if (claims.length === 0) return <NoCases />;

  return (
    <CaseTable
      caption={t('title')}
      columns={{
        title: t('case_list.columns.case'),
        step: t('case_list.columns.next_step'),
        turn: t('case_list.columns.turn'),
        phase: t('case_list.columns.stage'),
        member: t('source.member'),
        updated: t('table.headers.updated'),
      }}
      groups={groupCases(claims).map(({ group, rows }) => ({
        key: group,
        label: t(`case_list.group.${group}`),
        rows: rows.map(({ claim, turn }) => (
          <CaseTableRow key={claim.id} claim={claim} turn={turn} />
        )),
      }))}
    />
  );
}
