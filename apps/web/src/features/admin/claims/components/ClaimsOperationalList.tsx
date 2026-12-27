import { useTranslations } from 'next-intl';

import { CaseTable } from '@/components/office/case-table';

import { groupCases } from '../lib/case-turn';
import type { ClaimOperationalRow } from '../types';
import { CaseTableRow } from './CaseTableRow';
import { ClaimsOperationalEmpty } from './ClaimsOperationalEmpty';

/** The cases of one page, grouped by who acts now. */
export function ClaimsOperationalList({ claims }: Readonly<{ claims: ClaimOperationalRow[] }>) {
  const t = useTranslations('admin.claims_page');
  if (claims.length === 0) return <ClaimsOperationalEmpty />;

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
