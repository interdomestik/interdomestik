'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { CaseListLoading } from '@/components/office/case-list-loading';

import { PageSkeleton, type PageSkeletonProps } from './page-skeleton';

/** Read the role shell's client provider without resolving server request config. */
export function LocalizedPageSkeleton({
  titleKey,
  variant,
  testId,
  titleSize,
}: Readonly<{
  titleKey: string;
  /** `office-list` is the waiting list of standard 1.1, inside the scope of an office form. */
  variant: PageSkeletonProps['variant'] | 'office-list';
  testId?: string;
  titleSize?: NonNullable<PageSkeletonProps['titleSize']>;
}>): ReactElement {
  const t = useTranslations();

  if (variant === 'office-list') {
    return (
      <CaseListLoading title={t(titleKey)} loadingLabel={t('common.loading')} testId={testId} />
    );
  }

  return (
    <PageSkeleton
      title={t(titleKey)}
      loadingLabel={t('common.loading')}
      variant={variant}
      testId={testId}
      titleSize={titleSize}
    />
  );
}
