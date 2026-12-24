import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useRef, type RefObject } from 'react';

import { FactQuestion } from './fact-question';
import { FACT_QUESTIONS } from './intake-validation';
import { PRIMARY_ACTION_CLASS } from './organizer-styles';
import type { CategoryId, DraftState, FreeStartCopy, IssueId, SetDraftField } from './types';

const BACK_CLASS =
  'inline-flex items-center gap-2 rounded-lg pr-2 text-left font-[640] text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';

type Props = Readonly<{
  draft: DraftState;
  issueIds: ReadonlyArray<IssueId>;
  narrativeHeadingRef?: RefObject<HTMLHeadingElement | null>;
  /** Position in `FACT_QUESTIONS`; the flow owns it, so a new arrival starts at the first one. */
  question: number;
  selectedCategory: CategoryId;
  setDraftField: SetDraftField;
  t: FreeStartCopy;
  onBack: () => void;
  onContinue: () => void;
  onQuestion: (question: number) => void;
}>;

function Progress({ current, t }: Readonly<{ current: number; t: FreeStartCopy }>) {
  return (
    <p data-testid="free-start-progress" className="type-small flex items-center gap-3">
      <span>{t('details.progress', { current: current + 1, total: FACT_QUESTIONS.length })}</span>
      <span aria-hidden="true" className="flex gap-[5px]">
        {FACT_QUESTIONS.map((field, index) => (
          <span
            key={field}
            className={`h-1 w-[1.125rem] rounded-full forced-colors:border ${index <= current ? 'bg-primary' : 'bg-[hsl(var(--border-strong)/0.45)]'}`}
          />
        ))}
      </span>
    </p>
  );
}

function WayBack({ label, onBack }: Readonly<{ label: string; onBack: () => void }>) {
  return (
    <button type="button" onClick={onBack} className={BACK_CLASS}>
      <ArrowLeft aria-hidden="true" className="h-5 w-5 shrink-0" />
      {label}
    </button>
  );
}

type ForwardProps = Readonly<{
  last: boolean;
  t: FreeStartCopy;
  onForward: () => void;
}>;

function Forward({ last, t, onForward }: ForwardProps) {
  return (
    <button
      type="button"
      data-details-continue={last || undefined}
      data-testid={last ? 'free-start-review' : 'free-start-next-question'}
      onClick={onForward}
      className={`w-full sm:w-auto ${PRIMARY_ACTION_CLASS}`}
    >
      {t(last ? 'details.continue' : 'details.next')}
      <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
    </button>
  );
}

/** One question per view. Every field stays mounted, so moving between them loses nothing. */
export function FactsStep(props: Props) {
  const { draft, question, t } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const current = FACT_QUESTIONS[question];
  const last = question === FACT_QUESTIONS.length - 1;
  // A tap on what happened already moves on, so the button waits for a given answer there.
  const waitsForAnswer = current === 'issueType' && draft.issueType === '';

  useEffect(() => {
    // Only a step inside the questions moves the focus; an arrival has its own owner.
    if (!moved.current) return;
    moved.current = false;
    const heading = rootRef.current?.querySelector<HTMLElement>(`[data-question="${current}"] h4`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [current]);

  const goTo = (next: number) => {
    moved.current = true;
    props.onQuestion(next);
  };

  return (
    <div ref={rootRef} data-arrival className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <WayBack
          label={t(question === 0 ? 'details.back' : 'details.previous')}
          onBack={() => (question === 0 ? props.onBack() : goTo(question - 1))}
        />
        <Progress current={question} t={t} />
      </div>
      {FACT_QUESTIONS.map((name, index) => (
        <div key={name} hidden={index !== question} data-question={name}>
          <FactQuestion
            draft={draft}
            issueIds={props.issueIds}
            name={name}
            narrativeHeadingRef={props.narrativeHeadingRef}
            selectedCategory={props.selectedCategory}
            setDraftField={props.setDraftField}
            t={t}
            onAnswered={() => goTo(index + 1)}
          />
        </div>
      ))}
      {waitsForAnswer ? null : (
        <Forward
          last={last}
          t={t}
          onForward={() => (last ? props.onContinue() : goTo(question + 1))}
        />
      )}
    </div>
  );
}
