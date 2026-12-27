'use client';

import { Skeleton } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import styles from './office-list.module.css';

interface OpsLoadingStateProps {
  label?: string;
  appearance?: 'office';
  className?: string;
  testId?: string;
}

export function OpsLoadingState({
  label = 'Loading...',
  className,
  testId,
  appearance,
}: Readonly<OpsLoadingStateProps>) {
  if (appearance === 'office') {
    return <OfficeLoadingState className={className} testId={testId} />;
  }
  return (
    <div
      className={['flex flex-col items-center justify-center py-12 px-4 space-y-4', className]
        .filter(Boolean)
        .join(' ')}
      data-testid={testId}
    >
      <div className="space-y-3 w-full max-w-[400px]">
        <Skeleton className="h-4 w-[250px] mx-auto" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[300px] mx-auto" />
      </div>
      {label && <p className="text-sm text-muted-foreground animate-pulse">{label}</p>}
    </div>
  );
}

function OfficeLoadingState({
  className,
  testId,
}: Readonly<Pick<OpsLoadingStateProps, 'className' | 'testId'>>) {
  const t = useTranslations('common');
  return (
    <div className={`${styles.panel} space-y-4 p-4 ${className ?? ''}`} data-testid={testId}>
      <output className="block" aria-live="polite" aria-atomic="true">
        {t('loading')}
      </output>
      <div aria-hidden="true" className="grid gap-3 motion-reduce:[&>*]:animate-none">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-4/5" />
      </div>
    </div>
  );
}
