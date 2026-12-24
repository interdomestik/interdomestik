import { CompletionSummary } from './completion-summary';
import { FactsSoFar } from './facts-so-far';
import type { ConfidenceLevel, DraftState, FreeStartCopy, StepId, SupportContacts } from './types';

type Props = Readonly<{
  confidenceLevel: ConfidenceLevel;
  contacts: SupportContacts;
  continueHref: string;
  continueLabel: string;
  draft: DraftState;
  issueLabel: string;
  outcomeLabel: string;
  step: StepId;
  t: FreeStartCopy;
}>;

/** The review lists every fact itself, so nothing stands beside it. */
export function FreeStartSidebar(props: Props) {
  if (props.step === 'preview') return null;
  if (props.step !== 'complete') {
    return (
      <FactsSoFar
        draft={props.draft}
        issueLabel={props.issueLabel}
        outcomeLabel={props.outcomeLabel}
        t={props.t}
      />
    );
  }
  return (
    <aside className="self-start rounded-panel border border-border bg-card p-5 sm:p-6">
      <CompletionSummary
        confidenceLevel={props.confidenceLevel}
        contacts={props.contacts}
        continueHref={props.continueHref}
        continueLabel={props.continueLabel}
        t={props.t}
      />
    </aside>
  );
}
