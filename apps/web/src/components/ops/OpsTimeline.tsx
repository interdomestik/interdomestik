'use client';

import { formatPilotDate, formatPilotDateTime } from '@/lib/utils/date';
import { useLocale } from 'next-intl';

import { Clock, User } from 'lucide-react';
import { OpsEmptyState } from './OpsEmptyState';
import { OPS_TEST_IDS } from './testids';
import type { OpsTimelineEvent } from './types';

interface OpsTimelineProps {
  title: string;
  events: OpsTimelineEvent[];
  emptyLabel: string;
  emptySubtitle?: string;
  formatTimestamp?: (value: string) => string;
}

export function OpsTimeline({
  title,
  events,
  emptyLabel,
  emptySubtitle,
  formatTimestamp,
}: OpsTimelineProps): React.JSX.Element {
  const locale = useLocale();
  const when = ({ date, day }: OpsTimelineEvent): string => {
    if (day) return formatPilotDate(day, locale, '-');
    return formatTimestamp ? formatTimestamp(date) : formatPilotDateTime(date, locale, '-');
  };
  return (
    <div className="space-y-3" data-testid={OPS_TEST_IDS.TIMELINE.ROOT}>
      <h4 className="font-medium flex items-center gap-2">
        <Clock className="w-4 h-4" /> {title}
      </h4>
      {events.length === 0 ? (
        <OpsEmptyState
          title={emptyLabel}
          subtitle={emptySubtitle}
          className="py-6 bg-muted/10 rounded-lg border border-dashed"
          testId={OPS_TEST_IDS.TIMELINE.EMPTY}
        />
      ) : (
        <div className="border-l-2 border-muted ml-2 space-y-6 pl-4 py-2">
          {events.map(event => (
            <div key={event.id} className="relative" data-testid={OPS_TEST_IDS.TIMELINE.ITEM}>
              <div className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-muted-foreground/30 ring-4 ring-background" />
              <p className="text-sm font-medium">{event.title}</p>
              {event.description && (
                <p className="text-xs text-muted-foreground mt-0.5">{event.description}</p>
              )}
              <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                <span>{when(event)}</span>
                {event.actorName && (
                  <>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <User className="w-3 h-3" /> {event.actorName}
                    </span>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function toOpsTimelineEvents(events: unknown[]): OpsTimelineEvent[] {
  if (!Array.isArray(events)) return [];
  return events.flatMap(rawEvent => {
    const e = rawEvent as {
      id?: string;
      title?: string;
      action?: string;
      description?: string;
      note?: string;
      createdAt?: string;
      date?: string;
      actorName?: string;
      performedBy?: string;
    };
    const date = e.createdAt || e.date;

    if (!e.id || !date) {
      return [];
    }

    return [
      {
        id: e.id ?? '',
        title: e.title || e.action || 'Event',
        description: e.description || e.note,
        date,
        actorName: e.actorName || e.performedBy,
      },
    ];
  });
}
