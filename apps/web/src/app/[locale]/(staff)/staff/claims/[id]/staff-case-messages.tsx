import type { ComponentProps } from 'react';
import { MessagingPanel } from '@/components/messaging/messaging-panel';
import {
  SECTION_HEADING,
  SECTION_MESSAGES,
} from '@/features/staff/claims/components/staff-claim-workspace-view';

/** The staff conversation keeps the existing explicit public/internal audience control. */
export function StaffCaseMessages({
  title,
  internalNoteGuidance,
  panel,
}: Readonly<{
  title: string;
  internalNoteGuidance: string;
  panel: ComponentProps<typeof MessagingPanel>;
}>) {
  return (
    <section
      aria-labelledby={`${SECTION_MESSAGES}-title`}
      className="rounded-lg border bg-white p-3 sm:p-4"
      data-testid="staff-claim-detail-messaging"
      id={SECTION_MESSAGES}
    >
      <h2 className={SECTION_HEADING} id={`${SECTION_MESSAGES}-title`}>
        {title}
      </h2>
      <p
        className="mt-2 text-sm text-muted-foreground"
        data-testid="staff-claim-internal-note-guidance"
      >
        {internalNoteGuidance}
      </p>
      <div className="mt-3">
        <MessagingPanel {...panel} />
      </div>
    </section>
  );
}
