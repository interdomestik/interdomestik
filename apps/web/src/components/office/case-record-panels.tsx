import { useId, type ReactNode } from 'react';

import { OFFICE_FORM } from './office-form';
import styles from './office-panels.module.css';

export function CaseNextStepPanel({
  title,
  step,
  action,
}: Readonly<{ title: string; step: ReactNode; action?: ReactNode }>) {
  const id = useId();
  return (
    <section {...OFFICE_FORM} aria-labelledby={id} className={`${styles.panel} ${styles.next}`}>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{step}</p>
      </div>
      {action && <div className={styles.nextAction}>{action}</div>}
    </section>
  );
}

type Fact = Readonly<{ key: string; label: string; value: ReactNode }>;

export function CaseFactsPanel({
  title,
  facts,
}: Readonly<{ title: string; facts: readonly Fact[] }>) {
  const id = useId();
  return (
    <aside {...OFFICE_FORM} aria-labelledby={id} className={`${styles.panel} ${styles.facts}`}>
      <h2 id={id}>{title}</h2>
      <dl>
        {facts.map(({ key, label, value }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
