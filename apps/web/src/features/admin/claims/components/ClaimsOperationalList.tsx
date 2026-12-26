'use client';

import {
  Button,
  StateBlock,
  Table,
  TableBody,
  TableCaption,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import { Link } from '@/i18n/routing';

import { groupCases } from '../lib/case-turn';
import type { ClaimOperationalRow } from '../types';
import styles from './case-table.module.css';
import { CaseTableRow } from './CaseTableRow';

const FILTER_PARAMS = ['search', 'status', 'assigned', 'diaspora', 'lifecycle'];

function NoCases() {
  const t = useTranslations('admin.claims_page');
  const searchParams = useSearchParams();
  const isFiltered = FILTER_PARAMS.some(name => searchParams.get(name));

  return (
    <div className={styles.panel} data-testid="ops-table-empty">
      {isFiltered ? (
        <StateBlock
          kind="empty"
          title={t('table.empty_state')}
          description={t('case_list.filtered_hint')}
          action={
            <Button asChild variant="outline">
              <Link href="/admin/claims">{t('case_list.clear_filters')}</Link>
            </Button>
          }
        />
      ) : (
        <StateBlock
          kind="empty"
          title={t('case_list.empty')}
          description={t('case_list.empty_hint')}
        />
      )}
    </div>
  );
}

/** The cases of one page, grouped by who acts now. */
export function ClaimsOperationalList({ claims }: Readonly<{ claims: ClaimOperationalRow[] }>) {
  const t = useTranslations('admin.claims_page');
  if (claims.length === 0) return <NoCases />;

  const columns = [
    t('case_list.columns.case'),
    t('case_list.columns.next_step'),
    t('case_list.columns.turn'),
    t('case_list.columns.stage'),
    t('source.member'),
    t('table.headers.updated'),
  ];

  return (
    <div className={styles.list}>
      <Table>
        <TableCaption className="sr-only">{t('title')}</TableCaption>
        <TableHeader>
          <TableRow>
            {columns.map(column => (
              <TableHead key={column}>{column}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {groupCases(claims).map(({ group, rows }) => (
          <TableBody key={group}>
            <TableRow className={styles.group}>
              <TableHead scope="rowgroup" colSpan={columns.length}>
                {t(`case_list.group.${group}`)}
              </TableHead>
            </TableRow>
            {rows.map(({ claim, turn }) => (
              <CaseTableRow key={claim.id} claim={claim} turn={turn} />
            ))}
          </TableBody>
        ))}
      </Table>
    </div>
  );
}
