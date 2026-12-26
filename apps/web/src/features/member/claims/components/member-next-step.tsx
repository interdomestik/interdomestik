import type { ReactNode } from 'react';

import styles from './member-next-step.module.css';

export type MemberNextStepFact = Readonly<{ term: string; value: ReactNode; testId?: string }>;

/** Who acts, what happens, until when. The caller supplies only what is stored or read. */
export function MemberNextStep({
  label,
  facts,
  note,
  noteTestId,
  testId,
}: Readonly<{
  label: string;
  facts: readonly MemberNextStepFact[];
  note?: ReactNode;
  noteTestId?: string;
  testId?: string;
}>) {
  return (
    <section aria-label={label} className={styles.next} data-testid={testId}>
      <dl className={styles.facts}>
        {facts.map(fact => (
          <div key={fact.term}>
            <dt>{fact.term}</dt>
            <dd data-testid={fact.testId}>{fact.value}</dd>
          </div>
        ))}
      </dl>
      {note ? (
        <p className={styles.note} data-testid={noteTestId}>
          {note}
        </p>
      ) : null}
    </section>
  );
}
