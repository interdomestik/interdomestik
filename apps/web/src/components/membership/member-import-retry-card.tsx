'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { ImportStatusCard } from './member-import-card';

export function ImportRetryCard({
  testId,
  title,
  text,
  beside = false,
  onRetry,
  asking = false,
}: Readonly<{
  testId: string;
  title: string;
  text?: string;
  /** A red notice beside the card it concerns. */
  beside?: boolean;
  onRetry?: () => void;
  asking?: boolean;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  return (
    <ImportStatusCard
      testId={testId}
      look={beside ? 'failed' : 'error'}
      title={title}
      text={text}
      actions={
        onRetry && (
          <Button
            type="button"
            variant={beside ? 'outline' : undefined}
            data-import-retry=""
            disabled={asking}
            onClick={onRetry}
          >
            {t('retry')}
          </Button>
        )
      }
    />
  );
}
