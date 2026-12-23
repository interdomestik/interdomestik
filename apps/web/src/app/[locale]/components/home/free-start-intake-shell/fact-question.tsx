import { ArrowRight, Check } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';

import {
  ANSWER_ARROW_CLASS,
  ANSWER_CLASS,
  QUESTION_HEADING_CLASS,
  QUESTION_LABEL_CLASS,
} from '../journey-styles';
import { focusFragmentTarget } from './arrival-navigation';
import { OUTCOME_IDS } from './constants';
import type { FactName } from './intake-validation';
import type { CategoryId, DraftState, FreeStartCopy, IssueId, SetDraftField } from './types';

const LINK_CLASS =
  'mt-1 inline-flex min-h-11 items-center rounded-lg font-[640] text-primary underline decoration-1 underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';
const FIELD_CLASS =
  'mt-4 w-full min-w-0 rounded-lg border border-[hsl(var(--input))] bg-card px-4 py-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring';

type Props = Readonly<{
  draft: DraftState;
  issueIds: ReadonlyArray<IssueId>;
  name: FactName;
  narrativeHeadingRef?: RefObject<HTMLHeadingElement | null>;
  selectedCategory: CategoryId;
  setDraftField: SetDraftField;
  t: FreeStartCopy;
  /** Goes on after a choice that needs nothing more. */
  onAnswered: () => void;
}>;

const headingId = (name: FactName) =>
  name === 'summary' ? 'free-start-narrative-heading' : `free-start-${name}-heading`;

type HeadingProps = Readonly<{
  children: ReactNode;
  name: FactName;
  ref?: RefObject<HTMLHeadingElement | null>;
}>;

function Heading({ children, name, ref }: HeadingProps) {
  return (
    <h4
      ref={ref}
      id={headingId(name)}
      tabIndex={-1}
      className={`scroll-mt-36 ${QUESTION_HEADING_CLASS}`}
    >
      {children}
    </h4>
  );
}

type AnswersProps = Readonly<{
  answers: readonly Readonly<{ id: string; label: string }>[];
  name: FactName;
  value: string;
  onSelect: (id: string) => void;
}>;

function Answers({ answers, name, value, onSelect }: AnswersProps) {
  return (
    <fieldset aria-labelledby={headingId(name)} className="mt-4 grid min-w-0 gap-2.5">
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
    </fieldset>
  );
}

function Narrative({
  draft,
  narrativeHeadingRef,
  selectedCategory,
  setDraftField,
  t,
}: Readonly<Props>) {
  const hasAdvice = selectedCategory === 'vehicle' || selectedCategory === 'property';
  return (
    <>
      <Heading name="summary" ref={narrativeHeadingRef}>
        <label htmlFor="free-start-summary" className={QUESTION_LABEL_CLASS}>
          {t('details.summary')}
        </label>
      </Heading>
      {narrativeHeadingRef && hasAdvice ? (
        <a
          href="#free-start-urgent-advice-heading"
          onClick={focusFragmentTarget}
          className={LINK_CLASS}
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
  );
}

type FieldProps = Props & Readonly<{ name: 'counterparty' | 'incidentDate' }>;

function Field({ draft, name, setDraftField, t }: FieldProps) {
  const isDate = name === 'incidentDate';
  const id = `free-start-${name}`;
  return (
    <>
      <Heading name={name}>
        <label htmlFor={id} className={QUESTION_LABEL_CLASS}>
          {t(`details.${name}`)}
        </label>
      </Heading>
      <input
        id={id}
        aria-label={t(`details.${name}`)}
        type={isDate ? 'date' : 'text'}
        value={draft[name]}
        onChange={event => setDraftField(name, event.target.value)}
        placeholder={isDate ? undefined : t('details.counterpartyPlaceholder')}
        className={FIELD_CLASS}
      />
    </>
  );
}

export function FactQuestion(props: Props) {
  const { draft, name, setDraftField, t } = props;
  if (name === 'summary') return <Narrative {...props} />;
  if (name === 'incidentDate' || name === 'counterparty') return <Field {...props} name={name} />;

  const isIssue = name === 'issueType';
  const ids: readonly string[] = isIssue ? props.issueIds : OUTCOME_IDS;
  const labels = isIssue ? `issues.${props.selectedCategory}` : 'outcomes';
  return (
    <>
      <Heading name={name}>{t(`details.${name}`)}</Heading>
      <Answers
        answers={ids.map(id => ({ id, label: t(`${labels}.${id}`) }))}
        name={name}
        value={draft[name]}
        onSelect={id => {
          setDraftField(name, id as DraftState[typeof name]);
          if (isIssue) props.onAnswered();
        }}
      />
    </>
  );
}
