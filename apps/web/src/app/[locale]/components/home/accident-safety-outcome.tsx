import { ShieldAlert } from 'lucide-react';
import { ACCIDENT_JOURNEY_HEADING_ID } from './accident-journey-frame';
import { BACK_ACTION_CLASS, QUESTION_HEADING_CLASS } from './journey-styles';

type AccidentSafetyOutcomeProps = Readonly<{
  body: string;
  emergency: string;
  onBack: (focusHeading: boolean) => void;
  backLabel: string;
  title: string;
}>;

export function AccidentSafetyOutcome({
  backLabel,
  body,
  emergency,
  onBack,
  title,
}: AccidentSafetyOutcomeProps) {
  return (
    <div className="space-y-5">
      <ShieldAlert aria-hidden="true" className="h-9 w-9 text-warning-soft-foreground" />
      <h2 id={ACCIDENT_JOURNEY_HEADING_ID} tabIndex={-1} className={QUESTION_HEADING_CLASS}>
        {title}
      </h2>
      <p className="text-base leading-7 text-muted-foreground">{body}</p>
      <p className="rounded-panel border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] px-4 py-3 text-base font-semibold leading-7">
        {emergency}
      </p>
      <button
        type="button"
        onClick={event => onBack(event.detail === 0)}
        className={BACK_ACTION_CLASS}
      >
        {backLabel}
      </button>
    </div>
  );
}
