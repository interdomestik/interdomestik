import styles from '@/features/staff/claims/components/staff-claim-dossier.module.css';
import type { ComponentProps } from 'react';
import { ClaimActionPanel } from '@/components/staff/claim-action-panel';
import {
  SECTION_HANDLING,
  SECTION_HEADING,
} from '@/features/staff/claims/components/staff-claim-workspace-view';

/** Presentation of the existing staff commands; the route supplies authorized data. */
export function StaffCaseHandling({
  title,
  reassignmentGuidance,
  panel,
}: Readonly<{
  title: string;
  reassignmentGuidance: string;
  panel: ComponentProps<typeof ClaimActionPanel>;
}>) {
  return (
    <section
      aria-labelledby={`${SECTION_HANDLING}-title`}
      className={styles.handling}
      data-testid="staff-claim-detail-actions"
      id={SECTION_HANDLING}
    >
      <h2 className={SECTION_HEADING} id={`${SECTION_HANDLING}-title`}>
        {title}
      </h2>
      {panel.assignmentOptions.length > 0 ? (
        <p className={styles.handover} data-testid="staff-claim-reassignment-guidance">
          {reassignmentGuidance}
        </p>
      ) : null}
      <div className="mt-3">
        <ClaimActionPanel {...panel} />
      </div>
    </section>
  );
}
