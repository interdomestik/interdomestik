import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

import { ANSWER_ARROW_CLASS, ANSWER_CLASS, QUESTION_HEADING_CLASS } from '../journey-styles';
import { focusFragmentTarget } from './arrival-navigation';
import { OUTCOME_IDS } from './constants';
import { FACT_QUESTIONS } from './intake-validation';
import { PRIMARY_ACTION_CLASS } from './organizer-styles';
import type {
  CategoryId,
  DraftField,
  DraftState,
  FreeStartCopy,
  IssueId,
  SetDraftField,
} from './types';

const BACK_CLASS =
  'inline-flex items-center gap-2 rounded-lg pr-2 text-left font-[640] text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';
const LINK_CLASS =
  'inline-flex min-h-11 items-center rounded-lg font-[640] text-primary underline decoration-1 underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';
const FIELD_CLASS =
  'mt-4 w-full min-w-0 rounded-lg border border-[hsl(var(--input))] bg-card px-4 py-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring';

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

type AnswersProps = Readonly<{
  answers: readonly Readonly<{ id: string; label: string }>[];
  labelledBy: string;
  value: string;
  onSelect: (id: string) => void;
}>;

function Answers({ answers, labelledBy, value, onSelect }: AnswersProps) {
  return (
    <div role="group" aria-labelledby={labelledBy} className="mt-4 grid gap-2.5">
      {answers.map(({ id, label }) => {
        const Icon = value === id ? Check : ArrowRight;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            data-answer={id}
            onClick={() => onSelect(id)}
            className={ANSWER_CLASS}
          >
            <span className="min-w-0">{label}</span>
            <Icon aria-hidden="true" className={ANSWER_ARROW_CLASS} />
          </button>
        );
      })}
    </div>
  );
}

/** One question per view. Every field stays mounted, so moving between them loses nothing. */
export function FactsStep(props: Props) {
  const { draft, question, setDraftField, t } = props;
  const headings = useRef<Partial<Record<DraftField, HTMLHeadingElement | null>>>({});
  const moved = useRef(false);
  const last = question === FACT_QUESTIONS.length - 1;

  useEffect(() => {
    // Only a step inside the questions moves the focus; an arrival has its own owner.
    if (!moved.current) return;
    moved.current = false;
    const heading = headings.current[FACT_QUESTIONS[question]];
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [question]);

  const goTo = (next: number) => {
    moved.current = true;
    props.onQuestion(next);
  };

  const heading = (field: DraftField, label: ReactNode) => (
    <h4
      id={field === 'summary' ? 'free-start-narrative-heading' : `free-start-${field}-heading`}
      ref={node => {
        headings.current[field] = node;
        if (field === 'summary' && props.narrativeHeadingRef) {
          props.narrativeHeadingRef.current = node;
        }
      }}
      tabIndex={-1}
      className={`scroll-mt-36 ${QUESTION_HEADING_CLASS}`}
    >
      {label}
    </h4>
  );
  const view = (name: DraftField, content: ReactNode) => (
    <div hidden={FACT_QUESTIONS[question] !== name} data-question={name}>
      {content}
    </div>
  );
  const answered = draft[FACT_QUESTIONS[question]].trim() !== '';
  const choosing = FACT_QUESTIONS[question] === 'issueType';

  return (
    <div data-arrival className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <button
          type="button"
          onClick={question === 0 ? props.onBack : () => goTo(question - 1)}
          className={BACK_CLASS}
        >
          <ArrowLeft aria-hidden="true" className="h-5 w-5 shrink-0" />
          {t(question === 0 ? 'details.back' : 'details.previous')}
        </button>
        <Progress current={question} t={t} />
      </div>
      {view(
        'summary',
        <>
          {heading('summary', <label htmlFor="free-start-summary">{t('details.summary')}</label>)}
          {props.narrativeHeadingRef &&
          (props.selectedCategory === 'vehicle' || props.selectedCategory === 'property') ? (
            <a
              href="#free-start-urgent-advice-heading"
              onClick={focusFragmentTarget}
              className={`mt-1 ${LINK_CLASS}`}
            >
              {t('urgentAdvice.heading')}
            </a>
          ) : null}
          <textarea
            id="free-start-summary"
            aria-label={t('details.summary')}
            value={draft.summary}
            onChange={event => setDraftField('summary', event.target.value)}
            placeholder={t('details.summaryPlaceholder')}
            rows={5}
            className={`${FIELD_CLASS} leading-6`}
          />
        </>
      )}
      {view(
        'issueType',
        <>
          {heading('issueType', t('details.issueType'))}
          <Answers
            answers={props.issueIds.map(id => ({
              id,
              label: t(`issues.${props.selectedCategory}.${id}`),
            }))}
            labelledBy="free-start-issueType-heading"
            value={draft.issueType}
            onSelect={id => {
              setDraftField('issueType', id as DraftState['issueType']);
              goTo(FACT_QUESTIONS.indexOf('issueType') + 1);
            }}
          />
        </>
      )}
      {view(
        'incidentDate',
        <>
          {heading(
            'incidentDate',
            <label htmlFor="free-start-incident-date">{t('details.incidentDate')}</label>
          )}
          <input
            id="free-start-incident-date"
            aria-label={t('details.incidentDate')}
            type="date"
            value={draft.incidentDate}
            onChange={event => setDraftField('incidentDate', event.target.value)}
            className={FIELD_CLASS}
          />
        </>
      )}
      {view(
        'counterparty',
        <>
          {heading(
            'counterparty',
            <label htmlFor="free-start-counterparty">{t('details.counterparty')}</label>
          )}
          <input
            id="free-start-counterparty"
            aria-label={t('details.counterparty')}
            type="text"
            value={draft.counterparty}
            onChange={event => setDraftField('counterparty', event.target.value)}
            placeholder={t('details.counterpartyPlaceholder')}
            className={FIELD_CLASS}
          />
        </>
      )}
      {view(
        'desiredOutcome',
        <>
          {heading('desiredOutcome', t('details.desiredOutcome'))}
          <Answers
            answers={OUTCOME_IDS.map(id => ({ id, label: t(`outcomes.${id}`) }))}
            labelledBy="free-start-desiredOutcome-heading"
            value={draft.desiredOutcome}
            onSelect={id => setDraftField('desiredOutcome', id as DraftState['desiredOutcome'])}
          />
        </>
      )}
      {/* A tap on what happened already moves on, so the button waits for a given answer there. */}
      {choosing && !answered ? null : (
        <button
          type="button"
          data-details-continue={last || undefined}
          data-testid={last ? 'free-start-review' : 'free-start-next-question'}
          onClick={last ? props.onContinue : () => goTo(question + 1)}
          className={`w-full sm:w-auto ${PRIMARY_ACTION_CLASS}`}
        >
          {t(last ? 'details.continue' : 'details.next')}
          <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
        </button>
      )}
    </div>
  );
}
