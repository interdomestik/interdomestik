'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type ReactNode } from 'react';

import styles from './admin-home.module.css';

export function AdminOverviewPhaseSort({
  rows,
}: Readonly<{ rows: readonly { key: string; count: number; content: ReactNode }[] }>) {
  const t = useTranslations('nav.office.adminOverview.stageSort');
  const [sort, setSort] = useState<'phase' | 'count'>('phase');
  const listId = useId();
  const sortId = useId();
  const ordered = sort === 'count' ? [...rows].sort((a, b) => b.count - a.count) : rows;

  return (
    <>
      <label className={styles.phaseSort} htmlFor={sortId}>
        <span>{t('label')}</span>
        <select
          id={sortId}
          aria-controls={listId}
          className={styles.target}
          value={sort}
          onChange={event => setSort(event.currentTarget.value === 'count' ? 'count' : 'phase')}
          data-testid="admin-overview-stage-sort"
        >
          <option value="phase">{t('phase')}</option>
          <option value="count">{t('count')}</option>
        </select>
      </label>
      <ul id={listId} className={styles.phaseRows}>
        {ordered.map(({ key, content }) => (
          <li key={key} className={styles.phaseRow} data-testid="admin-overview-stage-row">
            {content}
          </li>
        ))}
      </ul>
    </>
  );
}
