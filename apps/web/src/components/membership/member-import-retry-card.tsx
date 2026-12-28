'use client';

import { useAccountTabScope } from '@/components/shell/account-tab-scope';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { ImportStatusCard } from './member-import-card';

export function ImportRetryCard({
  testId,
  title,
  text,
  beside = false,
  onRetry,
}: Readonly<{
  testId: string;
  title: string;
  text?: string;
  /** A red notice beside the card it concerns. */
  beside?: boolean;
  onRetry: () => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const retryCheck = useAccountTabScope()?.retryCheck;
  return (
    <ImportStatusCard
      testId={testId}
      look={beside ? 'failed' : 'error'}
      title={title}
      text={text}
      actions={
        <Button
          type="button"
          variant={beside ? 'outline' : undefined}
          data-import-retry=""
          onClick={retryCheck ?? onRetry}
        >
          {t('retry')}
        </Button>
      }
    />
  );
}
