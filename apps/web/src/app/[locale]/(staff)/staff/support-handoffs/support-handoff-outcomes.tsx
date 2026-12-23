'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type HandoffStep = 'accept' | 'close' | 'reassign' | 'response';

export type HandoffOutcomeLabels = Readonly<{
  keptText: string;
  refused: string;
  responseRefused: string;
  unconfirmed: string;
}>;

/** What was submitted: the step, and the reference of the handoff it was submitted for. */
type Submission = Readonly<{
  label: string;
  nextStaffId?: string;
  reference: string;
  text?: string;
}>;
/** What staff can still change after a refusal. */
type Changes = Partial<Pick<Submission, 'nextStaffId' | 'text'>>;
type Outcome = Submission & Readonly<{ state: 'pending' | 'refused' | 'unconfirmed' }>;
type StepResult = Readonly<{ success: boolean; code?: string }>;

type Outcomes = Readonly<{
  entries: Readonly<Record<string, Outcome | null>>;
  labels: HandoffOutcomeLabels;
  keepChanges: (key: string, changes: Changes) => void;
  record: (key: string, next: (current: Outcome | null) => Outcome | null) => void;
  showText: (key: string, isShown: boolean) => void;
  /** The steps whose own field shows the text at present. */
  shown: Readonly<Record<string, boolean>>;
}>;

const OutcomesContext = createContext<Outcomes | null>(null);

const outcomeClasses = 'text-sm font-medium text-red-700';

function outcomeMessage(key: string, state: Outcome['state'], labels: HandoffOutcomeLabels) {
  if (state === 'unconfirmed') return labels.unconfirmed;
  return key.endsWith(':response') ? labels.responseRefused : labels.refused;
}

async function settle(run: () => Promise<StepResult>) {
  try {
    const result = await run();
    if (result.success) return 'done';
    // An unexpected failure may have come after the write, so it is no refusal.
    return result.code === 'INTERNAL_SERVER_ERROR' ? 'unconfirmed' : 'refused';
  } catch {
    return 'unconfirmed';
  }
}

/**
 * One step of one handoff. Its outcome is kept by the page, so it is shown even when the row, or
 * only its form, is gone before the answer arrives.
 */
export function useHandoffStep(handoffId: string, step: HandoffStep) {
  const outcomes = useContext(OutcomesContext);
  if (!outcomes) throw new Error('useHandoffStep needs the support handoff outcomes');
  const { entries, keepChanges, labels, record } = outcomes;
  const key = `${handoffId}:${step}`;
  const outcome = entries[key] ?? null;

  async function submit(submission: Submission, run: () => Promise<StepResult>) {
    record(key, () => ({ ...submission, state: 'pending' }));
    const state = await settle(run);
    // What was changed while the answer was pending is what to keep.
    record(key, current => (state === 'done' ? null : { ...submission, ...current, state }));
    return state;
  }

  return {
    isPending: outcome?.state === 'pending',
    /** Takes over what staff change in a step that was not accepted. */
    keepChanges: (changes: Changes) => keepChanges(key, changes),
    /** Shown beside the step for sighted staff. The list announces it. */
    message:
      outcome && outcome.state !== 'pending' ? outcomeMessage(key, outcome.state, labels) : null,
    /** What was sent and not confirmed, so that a form that comes back can offer it again. */
    submission: outcome,
    submit,
  };
}

/** While the step's own field shows the text, the list does not repeat it. */
export function useShownStepText(handoffId: string, step: HandoffStep, isShown: boolean) {
  const showText = useContext(OutcomesContext)?.showText;
  const key = `${handoffId}:${step}`;
  useEffect(() => {
    if (!isShown || !showText) return;
    showText(key, true);
    return () => showText(key, false);
  }, [isShown, key, showText]);
}

/** Text that can no longer be sent from here, but still be read, selected and copied. */
export function KeptHandoffText({ label, text }: Readonly<{ label: string; text: string }>) {
  return (
    <label className="mt-3 block text-xs font-medium text-slate-700">
      {label}
      <textarea
        readOnly
        value={text}
        className="mt-1 min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm leading-6"
        data-testid="staff-support-handoff-kept-text"
      />
    </label>
  );
}

export function HandoffStepMessage({ id, message }: Readonly<{ id: string; message: string }>) {
  return (
    <p id={id} className={outcomeClasses}>
      {message}
    </p>
  );
}

/** Holds the outcomes above everything on the page that a search, a filter or a refresh changes. */
export function SupportHandoffOutcomes({
  children,
  labels,
}: Readonly<{ children: ReactNode; labels: HandoffOutcomeLabels }>) {
  const [entries, setEntries] = useState<Outcomes['entries']>({});
  const record = useCallback<Outcomes['record']>(
    (key, next) => setEntries(current => ({ ...current, [key]: next(current[key] ?? null) })),
    []
  );
  const keepChanges = useCallback<Outcomes['keepChanges']>(
    (key, changes) =>
      setEntries(current => {
        const outcome = current[key];
        return outcome ? { ...current, [key]: { ...outcome, ...changes } } : current;
      }),
    []
  );
  const [shown, setShown] = useState<Outcomes['shown']>({});
  const showText = useCallback<Outcomes['showText']>(
    (key, isShown) => setShown(current => ({ ...current, [key]: isShown })),
    []
  );
  const value = useMemo(
    () => ({ entries, keepChanges, labels, record, showText, shown }),
    [entries, keepChanges, labels, record, showText, shown]
  );

  return <OutcomesContext.Provider value={value}>{children}</OutcomesContext.Provider>;
}

/** The outcomes above the rows, each with the reference of its handoff. */
export function HandoffOutcomeAlerts() {
  const outcomes = useContext(OutcomesContext);
  if (!outcomes) return null;
  const { entries, labels, shown } = outcomes;

  return Object.entries(entries).map(([key, outcome]) =>
    outcome && outcome.state !== 'pending' ? (
      <div key={key} className="px-4 py-3" data-testid="staff-support-handoff-outcome">
        <p role="alert" className={outcomeClasses}>
          {outcome.reference}. {outcome.label}: {outcomeMessage(key, outcome.state, labels)}
        </p>
        {outcome.text && !shown[key] ? (
          <KeptHandoffText label={labels.keptText} text={outcome.text} />
        ) : null}
      </div>
    ) : null
  );
}
