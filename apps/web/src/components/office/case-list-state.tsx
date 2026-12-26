import { CircleAlert, Clock, Search } from 'lucide-react';
import type { ReactNode } from 'react';

import styles from './office-panels.module.css';

export function CaseListWaiting({ label }: Readonly<{ label: string }>) {
  return (
    <div className={styles.panel}>
      <div className={styles.waiting}>
        <Clock aria-hidden="true" />
        <output>{label}</output>
      </div>
      <div aria-hidden="true" aria-busy="true">
        {['first', 'second', 'third'].map(row => (
          <div key={row} className={styles.skeletonRow}>
            <span className={styles.skeletonPill} />
            <span className={styles.skeletonDate} />
            <span className={styles.skeletonTitle} />
            <span className={styles.skeletonStep} />
            <span className={styles.skeletonMeta} />
            <span className={styles.skeletonMember} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CaseListState({
  kind,
  title,
  description,
  action,
  announcement,
  testId,
  heading: Heading = 'h2',
}: Readonly<{
  kind: 'empty' | 'failed';
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  announcement?: ReactNode;
  testId?: string;
  heading?: 'h1' | 'h2' | 'p';
}>) {
  const Icon = kind === 'failed' ? CircleAlert : Search;
  return (
    <div
      className={`${styles.panel} ${styles.state}`}
      data-slot="state-block"
      data-kind={kind === 'failed' ? 'error' : kind}
      data-state={kind}
      data-office-list={kind === 'empty' ? '' : undefined}
      data-testid={testId}
    >
      <Icon aria-hidden="true" />
      <div role={kind === 'failed' ? 'alert' : undefined}>
        <Heading>{title}</Heading>
        {description && <div className={styles.description}>{description}</div>}
      </div>
      {action && <div className={styles.stateActions}>{action}</div>}
      {announcement}
    </div>
  );
}
