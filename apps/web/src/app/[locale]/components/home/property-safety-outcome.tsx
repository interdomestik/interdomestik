import { ShieldAlert } from 'lucide-react';
import { PROPERTY_JOURNEY_HEADING_ID } from './property-journey-frame';
import { BACK_ACTION_CLASS, QUESTION_HEADING_CLASS } from './journey-styles';

type PropertySafetyOutcomeProps = Readonly<{
  backLabel: string;
  body: string;
  emergency: string;
  onBack: (focusHeading: boolean) => void;
  title: string;
}>;

export function PropertySafetyOutcome(props: PropertySafetyOutcomeProps) {
  return (
    <div className="space-y-5">
      <ShieldAlert aria-hidden="true" className="h-9 w-9 text-warning-soft-foreground" />
      <h2 id={PROPERTY_JOURNEY_HEADING_ID} tabIndex={-1} className={QUESTION_HEADING_CLASS}>
        {props.title}
      </h2>
      <p className="text-base leading-7 text-muted-foreground">{props.body}</p>
      <p className="rounded-panel border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] px-4 py-3 text-base font-semibold leading-7">
        {props.emergency}
      </p>
      <button
        type="button"
        onClick={event => props.onBack(event.detail === 0)}
        className={BACK_ACTION_CLASS}
      >
        {props.backLabel}
      </button>
    </div>
  );
}
