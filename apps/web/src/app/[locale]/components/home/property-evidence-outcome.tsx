import { ArrowLeft, ArrowRight, Globe2 } from 'lucide-react';
import { PROPERTY_JOURNEY_HEADING_ID } from './property-journey-frame';
import { BACK_ACTION_CLASS, MAIN_ACTION_CLASS, QUESTION_HEADING_CLASS } from './journey-styles';

type PropertyEvidenceOutcomeProps = Readonly<{
  backLabel: string;
  body: string;
  continueLabel: string;
  crossBorder: boolean;
  diasporaBody: string;
  diasporaTitle: string;
  guidance: readonly string[];
  handoff: string;
  items: readonly string[];
  onBack: (focusHeading: boolean) => void;
  onContinue: () => void;
  title: string;
}>;

export function PropertyEvidenceOutcome(props: PropertyEvidenceOutcomeProps) {
  return (
    <div className="space-y-6">
      <h2 id={PROPERTY_JOURNEY_HEADING_ID} tabIndex={-1} className={QUESTION_HEADING_CLASS}>
        {props.title}
      </h2>
      <p className="text-base leading-7 text-muted-foreground">{props.body}</p>
      <ul className="space-y-3 border-y border-border py-5 text-base leading-7">
        {[...props.items, ...props.guidance].map(item => (
          <li key={item} className="flex gap-3">
            <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" />
            {item}
          </li>
        ))}
      </ul>
      {props.crossBorder ? (
        <div className="flex gap-3 rounded-panel bg-primary-soft p-4">
          <Globe2 aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
          <div>
            <h3 className="text-lg font-semibold">{props.diasporaTitle}</h3>
            <p className="mt-1 text-base leading-7 text-muted-foreground">{props.diasporaBody}</p>
          </div>
        </div>
      ) : null}
      <button
        type="button"
        onClick={event => props.onBack(event.detail === 0)}
        className={BACK_ACTION_CLASS}
      >
        <ArrowLeft aria-hidden="true" className="h-5 w-5" />
        {props.backLabel}
      </button>
      <p id="property-handoff-explanation" className="text-base leading-7 text-muted-foreground">
        {props.handoff}
      </p>
      <button
        type="button"
        aria-describedby="property-handoff-explanation"
        onClick={props.onContinue}
        className={MAIN_ACTION_CLASS}
      >
        {props.continueLabel}
        <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
      </button>
    </div>
  );
}
