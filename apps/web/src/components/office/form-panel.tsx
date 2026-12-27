import type { ReactNode } from 'react';

import styles from './form-panel.module.css';

/** Fields inside a form or confirmation, with room for the summary and action controls. */
export function FormPanel({
  summary,
  children,
}: Readonly<{ summary?: ReactNode; children?: ReactNode }>) {
  return (
    <div className={styles.fields}>
      {summary && <div className={styles.summary}>{summary}</div>}
      {children}
    </div>
  );
}
