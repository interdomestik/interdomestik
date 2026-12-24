import { ArrowLeft, Waypoints } from 'lucide-react';
import { INJURY_JOURNEY_HEADING_ID } from './injury-journey-frame';
import { BACK_ACTION_CLASS, QUESTION_HEADING_CLASS } from './journey-styles';

type InjuryReferralOutcomeProps = Readonly<{
  backLabel: string;
  body: string;
  onBack: (focusHeading: boolean) => void;
  title: string;
}>;

export function InjuryReferralOutcome(props: InjuryReferralOutcomeProps) {
  return (
    <div className="space-y-5">
      <Waypoints aria-hidden="true" className="h-9 w-9 text-primary" />
      <h2 id={INJURY_JOURNEY_HEADING_ID} tabIndex={-1} className={QUESTION_HEADING_CLASS}>
        {props.title}
      </h2>
      <p className="rounded-panel bg-primary-soft px-4 py-3 text-base leading-7 text-muted-foreground">
        {props.body}
      </p>
      <button
        type="button"
        onClick={event => props.onBack(event.detail === 0)}
        className={BACK_ACTION_CLASS}
      >
        <ArrowLeft aria-hidden="true" className="h-5 w-5" />
        {props.backLabel}
      </button>
    </div>
  );
}
