import { ArrowRight } from 'lucide-react';
import {
  ANSWER_ARROW_CLASS,
  ANSWER_CLASS,
  BACK_ACTION_CLASS,
  QUESTION_HEADING_CLASS,
} from './journey-styles';

type PublicJourneyQuestionProps<T extends string> = Readonly<{
  backLabel?: string;
  headingId: string;
  hint?: string;
  onBack?: (focusHeading: boolean) => void;
  onSelect: (answer: T, focusHeading: boolean) => void;
  options: readonly Readonly<{ id: T; label: string }>[];
  title: string;
}>;

export function PublicJourneyQuestion<T extends string>(props: PublicJourneyQuestionProps<T>) {
  return (
    <>
      <h2 id={props.headingId} tabIndex={-1} className={QUESTION_HEADING_CLASS}>
        {props.title}
      </h2>
      {props.hint ? <p className="mt-2 text-muted-foreground">{props.hint}</p> : null}
      <div className="mt-5 grid gap-2.5">
        {props.options.map(option => (
          <button
            key={option.id}
            type="button"
            onClick={event => props.onSelect(option.id, event.detail === 0)}
            className={ANSWER_CLASS}
          >
            <span className="min-w-0">{option.label}</span>
            <ArrowRight aria-hidden="true" className={ANSWER_ARROW_CLASS} />
          </button>
        ))}
      </div>
      {props.backLabel && props.onBack ? (
        <button
          type="button"
          onClick={event => props.onBack?.(event.detail === 0)}
          className={`mt-4 ${BACK_ACTION_CLASS}`}
        >
          {props.backLabel}
        </button>
      ) : null}
    </>
  );
}
