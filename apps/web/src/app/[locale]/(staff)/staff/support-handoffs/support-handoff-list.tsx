import type { ReactNode } from 'react';
import { SupportHandoffOutcomes, type HandoffOutcomeLabels } from './support-handoff-outcomes';

type Props = Readonly<{
  children: ReactNode;
  emptyLabel: string;
  isEmpty: boolean;
  label: string;
  outcomeLabels: HandoffOutcomeLabels;
}>;

/**
 * The mounted staff support-handoff queue list. A resolved attention row returns keyboard
 * focus here (SupportHandoffAttentionRow), so the named section (a labelled region) takes programmatic focus
 * only (tabIndex -1) and adds no tab stop.
 *
 * The outcomes stand above the rows and outlive them: a refused step is shown whatever the queue
 * lists when the answer arrives.
 */
export function SupportHandoffList({ children, emptyLabel, isEmpty, label, outcomeLabels }: Props) {
  return (
    <section
      className="divide-y"
      aria-label={label}
      tabIndex={-1}
      data-testid="staff-support-handoffs-list"
    >
      <SupportHandoffOutcomes labels={outcomeLabels}>{children}</SupportHandoffOutcomes>
      {isEmpty ? (
        <div
          className="px-4 py-10 text-center text-muted-foreground"
          data-testid="staff-support-handoffs-empty"
        >
          {emptyLabel}
        </div>
      ) : null}
    </section>
  );
}
