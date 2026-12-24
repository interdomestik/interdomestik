import { ArrowLeft, ExternalLink, Globe2 } from 'lucide-react';
import { FLIGHT_JOURNEY_HEADING_ID } from './flight-journey-frame';
import { BACK_ACTION_CLASS, QUESTION_HEADING_CLASS } from './journey-styles';

type FlightResultProps = Readonly<{
  backLabel: string;
  boundary: string;
  body: string;
  diasporaBody: string;
  diasporaTitle: string;
  distinctions: string;
  evidenceTitle: string;
  items: readonly string[];
  officialLabel: string;
  onBack: (focusHeading: boolean) => void;
  reform: string;
  title: string;
}>;

export function FlightResult(props: FlightResultProps) {
  return (
    <div className="space-y-6">
      <h2 id={FLIGHT_JOURNEY_HEADING_ID} tabIndex={-1} className={QUESTION_HEADING_CLASS}>
        {props.title}
      </h2>
      <p className="text-base leading-7 text-muted-foreground">{props.body}</p>
      <div>
        <h3 className="text-lg font-semibold">{props.evidenceTitle}</h3>
        <ul className="mt-3 space-y-3 border-y border-border py-5 text-base leading-7">
          {props.items.map(item => (
            <li key={item} className="flex gap-3">
              <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" />
              {item}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex gap-3 rounded-panel bg-primary-soft p-4">
        <Globe2 aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
        <div>
          <h3 className="text-lg font-semibold">{props.diasporaTitle}</h3>
          <p className="mt-1 text-base leading-7 text-muted-foreground">{props.diasporaBody}</p>
        </div>
      </div>
      <p className="text-base leading-7 text-muted-foreground">{props.distinctions}</p>
      <p className="rounded-panel border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] px-4 py-3 text-base leading-7">
        {props.reform}
      </p>
      <a
        href="https://europa.eu/youreurope/citizens/travel/passenger-rights/air/index_en.htm"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline decoration-1 underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        {props.officialLabel}
        <ExternalLink aria-hidden="true" className="h-5 w-5" />
      </a>
      <p className="border-t border-border pt-5 text-base leading-7 text-muted-foreground">
        {props.boundary}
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
