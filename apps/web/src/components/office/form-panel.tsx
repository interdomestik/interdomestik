import type { ReactNode } from 'react';

import styles from './form-panel.module.css';

/** Fields inside a form or confirmation, with room for the summary and action controls. */
export function FormPanel({
  summary,
  children,
  actions,
}: Readonly<{ summary?: ReactNode; children?: ReactNode; actions?: ReactNode }>) {
  return (
    <div className={styles.fields}>
      {summary && <div className={styles.summary}>{summary}</div>}
      {children}
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
