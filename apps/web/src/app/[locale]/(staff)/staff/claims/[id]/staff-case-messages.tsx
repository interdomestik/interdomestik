import styles from '@/features/staff/claims/components/staff-claim-dossier.module.css';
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
  replyGuidance,
  panel,
}: Readonly<{
  title: string;
  internalNoteGuidance: string;
  replyGuidance: string;
  panel: ComponentProps<typeof MessagingPanel>;
}>) {
  return (
    <section
      aria-labelledby={`${SECTION_MESSAGES}-title`}
      className={styles.communication}
      data-testid="staff-claim-detail-messaging"
      id={SECTION_MESSAGES}
    >
      <h2 className={SECTION_HEADING} id={`${SECTION_MESSAGES}-title`}>
        {title}
      </h2>
      <p className={styles.reply} data-testid="staff-claim-reply-guidance">
        {replyGuidance}
      </p>
      <p className={styles.privateNote} data-testid="staff-claim-internal-note-guidance">
        {internalNoteGuidance}
      </p>
      <div className="mt-3">
        <MessagingPanel {...panel} />
      </div>
    </section>
  );
}
