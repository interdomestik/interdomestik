import type { ReactNode } from 'react';

import styles from './kpi-strip.module.css';

export function KpiStrip({
  items,
  testId,
}: Readonly<{
  items: readonly { label: string; value: ReactNode; lead?: boolean }[];
  testId?: string;
}>) {
  return (
    <dl className={styles.strip} data-testid={testId}>
      {items.map(({ label, value, lead }) => (
        <div key={label} className={styles.metric} data-lead={lead || undefined}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
