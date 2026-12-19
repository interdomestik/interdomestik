'use client';

import { useLocale, useTranslations } from 'next-intl';

import { OpsTimeline } from '@/components/ops';
import { ReadFailedRetry } from '@/components/shared/read-failed-retry';
import type { TimelineEntry } from '@/features/claims/timeline/types';
import { formatPilotDateTime } from '@/lib/utils/date';

interface ClaimOpsTimelineProps {
  entries: TimelineEntry[];
  title: string;
  emptyLabel: string;
  /** The timeline read failed: show the failure and a retry, never the empty history. */
  readFailed?: Readonly<{ message: string; retryLabel: string }>;
  showNotes?: boolean;
}

export function ClaimOpsTimeline({
  entries,
  title,
  emptyLabel,
  readFailed,
  showNotes = false,
}: ClaimOpsTimelineProps) {
  const locale = useLocale();
  const t = useTranslations('claims.timeline');
  const tStatus = useTranslations('claims.status');

  const events = entries.map(entry => {
    const fromLabel = entry.fromStatus ? tStatus(entry.fromStatus) : t('initial');
    const toLabel = tStatus(entry.toStatus);
    return {
      id: entry.id,
      title: `${fromLabel} → ${toLabel}`,
      description: showNotes && entry.note ? entry.note : undefined,
      date: entry.timestamp.toISOString(),
      actorName: t(`actor_${entry.actorRole}`),
    };
  });

  if (readFailed) {
    return (
      <div className="space-y-3">
        <h4 className="font-medium">{title}</h4>
        <ReadFailedRetry
          message={readFailed.message}
          retryLabel={readFailed.retryLabel}
          testId="claim-timeline-read-failed"
        />
      </div>
    );
  }

  return (
    <OpsTimeline
      title={title}
      events={events}
      emptyLabel={emptyLabel}
      formatTimestamp={value => formatPilotDateTime(value, locale, value)}
    />
  );
}
