import type { SubscriptionRecord } from '@/app/[locale]/(app)/member/membership/_core';
import { OpsDocumentsPanel, OpsTimeline } from '@/components/ops';
import {
  toOpsDocuments,
  toOpsTimelineEvents,
  type DbDocument,
} from '@/components/ops/adapters/membership';
import { ReadFailedRetry } from '@/components/shared/read-failed-retry';
import { formatPilotDateTime } from '@/lib/utils/date';
import { useLocale, useTranslations } from 'next-intl';

export function MembershipRecords({
  subscription,
  documents,
  t,
}: Readonly<{
  subscription: SubscriptionRecord;
  documents: DbDocument[] | undefined;
  t: (key: string) => string;
}>) {
  const locale = useLocale();
  const error = useTranslations('common.portalError');
  return (
    <div className="grid min-w-0 items-start gap-6 md:grid-cols-2">
      <OpsTimeline
        title={t('timeline.title')}
        events={toOpsTimelineEvents(subscription, t)}
        emptyLabel={t('timeline.empty')}
        formatTimestamp={value => formatPilotDateTime(value, locale, t('plan.na'))}
      />
      {documents ? (
        <OpsDocumentsPanel
          title={t('documents.title')}
          documents={toOpsDocuments(documents)}
          emptyLabel={t('documents.empty')}
          viewLabel={t('documents.view')}
        />
      ) : (
        <ReadFailedRetry
          message={error('description')}
          retryLabel={error('retry')}
          testId="membership-documents-read-failed"
        />
      )}
    </div>
  );
}
