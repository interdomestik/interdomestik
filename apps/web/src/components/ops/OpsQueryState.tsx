'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { OpsEmptyState } from './OpsEmptyState';
import { OpsLoadingState } from './OpsLoadingState';
import styles from './office-list.module.css';

interface OpsQueryStateProps {
  loading?: boolean;
  error?: boolean;
  isEmpty?: boolean;
  isFiltered?: boolean;
  appearance?: 'office';
  errorAction?: ReactNode;
  onRetry?: () => void;
  emptyTitle?: string;
  officeEmptyTitle?: string;
  emptySubtitle?: string;
  emptyAction?: ReactNode;
  /** Localized error copy; the English defaults remain for callers that have not migrated. */
  errorLabel?: string;
  errorTitle?: string;
  retryLabel?: string;
  children: ReactNode;
  loadingLabel?: string;
  loadingTestId?: string;
  emptyTestId?: string;
  errorTestId?: string;
  className?: string;
}

export function OpsQueryState({
  loading,
  error,
  isEmpty,
  isFiltered,
  appearance,
  errorAction,
  onRetry,
  emptyTitle = 'No data found',
  officeEmptyTitle,
  emptySubtitle,
  emptyAction,
  errorLabel,
  errorTitle,
  retryLabel = 'Try Again',
  children,
  loadingLabel,
  loadingTestId,
  emptyTestId,
  errorTestId,
  className,
}: Readonly<OpsQueryStateProps>) {
  if (loading) {
    return (
      <div className={className}>
        <OpsLoadingState appearance={appearance} label={loadingLabel} testId={loadingTestId} />
      </div>
    );
  }

  if (error) {
    if (appearance === 'office') {
      return (
        <OfficeReadFailure
          className={className}
          errorAction={errorAction}
          errorLabel={errorLabel}
          errorTitle={errorTitle}
          onRetry={onRetry}
          errorTestId={errorTestId}
        />
      );
    }
    return (
      <div
        className={[
          'flex flex-col items-center justify-center py-12 px-4 text-center space-y-4 text-muted-foreground',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        data-testid={errorTestId}
      >
        <span>{errorLabel ?? 'Failed to load data'}</span>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry} className="gap-2">
            <RefreshCw className="w-4 h-4" /> {retryLabel}
          </Button>
        )}
      </div>
    );
  }

  if (isEmpty) {
    const emptyState = isFiltered ? 'filteredEmpty' : 'empty';
    return (
      <div className={className}>
        <OpsEmptyState
          officeState={appearance === 'office' ? emptyState : undefined}
          officeTitle={officeEmptyTitle}
          title={emptyTitle}
          subtitle={emptySubtitle}
          action={emptyAction}
          testId={emptyTestId}
        />
      </div>
    );
  }

  return <>{children}</>;
}

function OfficeReadFailure({
  className,
  errorAction,
  errorLabel,
  errorTitle,
  errorTestId,
  onRetry,
}: Readonly<
  Pick<
    OpsQueryStateProps,
    'className' | 'errorAction' | 'errorLabel' | 'errorTitle' | 'errorTestId' | 'onRetry'
  >
>) {
  const t = useTranslations('common.officeList');
  return (
    <div
      className={`${styles.panel} ${styles.targets} space-y-3 p-4 ${className ?? ''}`}
      data-testid={errorTestId}
    >
      <div role="alert">
        <p className="font-semibold">{errorTitle ?? t('readFailed')}</p>
        {errorLabel && <p>{errorLabel}</p>}
      </div>
      {errorAction}
      {onRetry && (
        <Button type="button" variant="outline" onClick={onRetry}>
          {t('retry')}
        </Button>
      )}
    </div>
  );
}
