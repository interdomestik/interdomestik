'use client';

import { PageHead } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

import { CaseListWaiting } from './case-list-state';
import styles from './office-form.module.css';

export function CaseListLoading({
  titleKey,
  testId,
}: Readonly<{ titleKey: string; testId?: string }>) {
  const t = useTranslations();
  return (
    <div className={styles.loading} data-testid={testId}>
      <PageHead title={t(titleKey)} />
      <CaseListWaiting label={t('common.loading')} />
    </div>
  );
}
