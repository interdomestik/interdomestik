'use client';

import { MessageSquareText } from 'lucide-react';
import { useSupportHandoffRowDetail } from './support-handoff-row-detail';

const BADGE_CLASS =
  'mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900';

type Props = Readonly<{
  collapseLabel: string;
  expandLabel: string;
  label: string;
}>;

/**
 * The "Needs follow-up" marker of one queue row. Inside a row it is a button that only moves focus
 * to that row's detail control and is named after what that control will do: it opens nothing,
 * reads nothing and writes nothing. Outside a row it stays a static marker.
 */
export function SupportHandoffFollowUpBadge({ collapseLabel, expandLabel, label }: Props) {
  const row = useSupportHandoffRowDetail();
  const content = (
    <>
      <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{label}</span>
    </>
  );

  if (!row) {
    return (
      <div className={BADGE_CLASS} data-testid="staff-support-handoff-needs-follow-up-badge">
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`${BADGE_CLASS} hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2`}
      aria-label={`${label}: ${row.isOpen ? collapseLabel : expandLabel}`}
      onClick={() => row.toggleRef.current?.focus()}
      data-testid="staff-support-handoff-needs-follow-up-badge"
    >
      {content}
    </button>
  );
}
