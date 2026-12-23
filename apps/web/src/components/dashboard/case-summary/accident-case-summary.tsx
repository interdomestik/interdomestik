import type { ReactNode } from 'react';

import type { CaseSummary } from '@interdomestik/domain-member';

import styles from '../member-rows.module.css';

export type CaseSummaryLabels = {
  reference: string;
  referenceFallback: string;
  status: string;
  statusValue: string;
  documentCount: string;
  documentCountValue?: string;
  nextStep: string;
  nextStepValue: string;
};

export type CaseSummaryCardProps = Readonly<{
  entry: ReactNode;
  labels: CaseSummaryLabels;
  referenceValue: string;
  summary: CaseSummary;
}>;

/** One case as a plain row: title, status and next step, with the whole row as the link's target. */
export function CaseSummaryCard({ entry, labels, referenceValue, summary }: CaseSummaryCardProps) {
  const headingId = `case-summary-${summary.id}`;
  const title = summary.title?.trim();
  const hasReference = Boolean(summary.reference?.trim());

  return (
    <article aria-labelledby={headingId} className={styles.row}>
      <div>
        <h3 id={headingId}>{title || referenceValue}</h3>
        <dl className={styles.facts}>
          {hasReference && title && title !== referenceValue && (
            <div>
              <dt>{labels.reference}</dt>
              <dd>{referenceValue}</dd>
            </div>
          )}
          <div className={styles.status}>
            <dt className="sr-only">{labels.status}</dt>
            <dd>{labels.statusValue}</dd>
          </div>
          {/* A closed case has no next step; its status already says how it ended. */}
          {summary.nextStep !== 'complete' && (
            <div data-needs-member={summary.nextStep === 'member_action' || undefined}>
              <dt>{labels.nextStep}</dt>
              <dd>{labels.nextStepValue}</dd>
            </div>
          )}
          <div>
            <dt>{labels.documentCount}</dt>
            <dd>{labels.documentCountValue ?? String(summary.documentCount)}</dd>
          </div>
        </dl>
      </div>
      {entry}
    </article>
  );
}
