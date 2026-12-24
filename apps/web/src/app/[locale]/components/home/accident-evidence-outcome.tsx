import { ArrowLeft, ArrowRight, Globe2 } from 'lucide-react';
import { ACCIDENT_JOURNEY_HEADING_ID } from './accident-journey-frame';
import { BACK_ACTION_CLASS, MAIN_ACTION_CLASS, QUESTION_HEADING_CLASS } from './journey-styles';

type AccidentEvidenceOutcomeProps = Readonly<{
  backLabel: string;
  body: string;
  continueLabel: string;
  diasporaBody: string;
  diasporaTitle: string;
  items: readonly string[];
  onBack: (focusHeading: boolean) => void;
  onContinue: () => void;
  title: string;
}>;

export function AccidentEvidenceOutcome({
  backLabel,
  body,
  continueLabel,
  diasporaBody,
  diasporaTitle,
  items,
  onBack,
  onContinue,
  title,
}: AccidentEvidenceOutcomeProps) {
  return (
    <div className="space-y-6">
      <h2 id={ACCIDENT_JOURNEY_HEADING_ID} tabIndex={-1} className={QUESTION_HEADING_CLASS}>
        {title}
      </h2>
      <p className="text-base leading-7 text-muted-foreground">{body}</p>
      <ul className="space-y-3 border-y border-border py-5 text-base leading-7">
        {items.map(item => (
          <li key={item} className="flex gap-3">
            <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" />
            {item}
          </li>
        ))}
      </ul>
      <div className="flex gap-3 rounded-panel bg-primary-soft p-4">
        <Globe2 aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
        <div>
          <h3 className="text-lg font-semibold">{diasporaTitle}</h3>
          <p className="mt-1 text-base leading-7 text-muted-foreground">{diasporaBody}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={event => onBack(event.detail === 0)}
        className={BACK_ACTION_CLASS}
      >
        <ArrowLeft aria-hidden="true" className="h-5 w-5 shrink-0" />
        {backLabel}
      </button>
      <button type="button" onClick={onContinue} className={MAIN_ACTION_CLASS}>
        {continueLabel}
        <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
      </button>
    </div>
  );
}
