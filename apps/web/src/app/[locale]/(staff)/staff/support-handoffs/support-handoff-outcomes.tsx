'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type HandoffStep = 'accept' | 'close' | 'reassign' | 'response';

export type HandoffOutcomeLabels = Readonly<{
  refused: string;
  responseRefused: string;
  unconfirmed: string;
}>;

/** What was submitted: the step, and the reference of the handoff it was submitted for. */
type Submission = Readonly<{ label: string; nextStaffId?: string; reference: string }>;
type Outcome = Submission & Readonly<{ state: 'pending' | 'refused' | 'unconfirmed' }>;
type StepResult = Readonly<{ success: boolean; code?: string }>;

type Outcomes = Readonly<{
  entries: Readonly<Record<string, Outcome | null>>;
  labels: HandoffOutcomeLabels;
  record: (key: string, outcome: Outcome | null) => void;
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
 * One step of one handoff. Its outcome is kept by the list, so it is shown even when the row, or
 * only its form, is gone before the answer arrives.
 */
export function useHandoffStep(handoffId: string, step: HandoffStep) {
  const outcomes = useContext(OutcomesContext);
  if (!outcomes) throw new Error('useHandoffStep needs the support handoff list');
  const { entries, labels, record } = outcomes;
  const key = `${handoffId}:${step}`;
  const outcome = entries[key] ?? null;

  async function submit(submission: Submission, run: () => Promise<StepResult>) {
    record(key, { ...submission, state: 'pending' });
    const state = await settle(run);
    record(key, state === 'done' ? null : { ...submission, state });
    return state;
  }

  return {
    isPending: outcome?.state === 'pending',
    /** Shown beside the step for sighted staff. The list announces it. */
    message:
      outcome && outcome.state !== 'pending' ? outcomeMessage(key, outcome.state, labels) : null,
    /** What was sent and not confirmed, so that a form that comes back can offer it again. */
    submission: outcome,
    submit,
  };
}

export function HandoffStepMessage({ id, message }: Readonly<{ id: string; message: string }>) {
  return (
    <p id={id} className={outcomeClasses}>
      {message}
    </p>
  );
}

/** Holds the outcomes and shows them above the rows, each with the reference of its handoff. */
export function SupportHandoffOutcomes({
  children,
  labels,
}: Readonly<{ children: ReactNode; labels: HandoffOutcomeLabels }>) {
  const [entries, setEntries] = useState<Outcomes['entries']>({});
  const record = useCallback<Outcomes['record']>(
    (key, outcome) => setEntries(current => ({ ...current, [key]: outcome })),
    []
  );
  const value = useMemo(() => ({ entries, labels, record }), [entries, labels, record]);

  return (
    <OutcomesContext.Provider value={value}>
      {Object.entries(entries).map(([key, outcome]) =>
        outcome && outcome.state !== 'pending' ? (
          <div key={key} className="px-4 py-3" data-testid="staff-support-handoff-outcome">
            <p role="alert" className={outcomeClasses}>
              {outcome.reference}. {outcome.label}: {outcomeMessage(key, outcome.state, labels)}
            </p>
          </div>
        ) : null
      )}
      {children}
    </OutcomesContext.Provider>
  );
}
