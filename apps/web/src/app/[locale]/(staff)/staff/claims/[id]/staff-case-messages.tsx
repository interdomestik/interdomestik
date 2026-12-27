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
  publicLabel,
  replyGuidance,
  panel,
}: Readonly<{
  title: string;
  publicLabel: string;
  replyGuidance: string;
  panel: ComponentProps<typeof MessagingPanel>;
}>) {
  return (
    <section
      data-claim-first-row
      aria-labelledby={`${SECTION_MESSAGES}-title`}
      className={styles.communication}
      data-testid="staff-claim-detail-messaging"
      id={SECTION_MESSAGES}
    >
      <h2 className={`sr-only ${SECTION_HEADING}`} id={`${SECTION_MESSAGES}-title`}>
        {title}
      </h2>
      <div className="mt-3">
        <MessagingPanel
          {...panel}
          publicLabel={publicLabel}
          replyGuidance={
            <p className={styles.reply} data-testid="staff-claim-reply-guidance">
              {replyGuidance}
            </p>
          }
        />
      </div>
    </section>
  );
}
