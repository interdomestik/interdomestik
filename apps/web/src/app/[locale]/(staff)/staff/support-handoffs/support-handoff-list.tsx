'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type Refusal = Readonly<{ label: string; subject: string }>;
type ReportRefusal = (handoffId: string, refusal: Refusal | null) => void;

const RefusalsContext = createContext<Readonly<Record<string, Refusal | null>>>({});
const ReportRefusalContext = createContext<ReportRefusal>(() => undefined);

export function useReportHandoffRefusal() {
  return useContext(ReportRefusalContext);
}

const refusalClasses = 'text-sm font-medium text-red-700';

/** The refused lifecycle step of one handoff, shown beside that handoff's actions. */
export function SupportHandoffRefusal({
  handoffId,
  message,
}: Readonly<{ handoffId: string; message: string }>) {
  const refusal = useContext(RefusalsContext)[handoffId];
  if (!refusal) return null;
  return (
    <p role="alert" className={refusalClasses}>
      {refusal.label}: {message}
    </p>
  );
}

type Props = Readonly<{
  children: ReactNode;
  emptyLabel: string;
  handoffIds: readonly string[];
  label: string;
  refusedLabel: string;
}>;

/**
 * The mounted staff support-handoff queue list. A resolved attention row returns keyboard
 * focus here (SupportHandoffAttentionRow), so the named section (a labelled region) takes programmatic focus
 * only (tabIndex -1) and adds no tab stop.
 *
 * It also holds refused lifecycle steps: a handoff that a colleague changed can leave the queue
 * with the refresh, and its refusal is then shown here instead of beside the missing row.
 */
export function SupportHandoffList({
  children,
  emptyLabel,
  handoffIds,
  label,
  refusedLabel,
}: Props) {
  const [refusals, setRefusals] = useState<Readonly<Record<string, Refusal | null>>>({});
  const report = useCallback<ReportRefusal>(
    (handoffId, refusal) => setRefusals(current => ({ ...current, [handoffId]: refusal })),
    []
  );

  return (
    <section
      className="divide-y"
      aria-label={label}
      tabIndex={-1}
      data-testid="staff-support-handoffs-list"
    >
      {Object.entries(refusals).map(([handoffId, refusal]) =>
        refusal && !handoffIds.includes(handoffId) ? (
          <p key={handoffId} role="alert" className={`px-4 py-3 ${refusalClasses}`}>
            {refusal.subject}. {refusal.label}: {refusedLabel}
          </p>
        ) : null
      )}
      <ReportRefusalContext.Provider value={report}>
        <RefusalsContext.Provider value={refusals}>{children}</RefusalsContext.Provider>
      </ReportRefusalContext.Provider>
      {handoffIds.length === 0 ? (
        <div
          className="px-4 py-10 text-center text-muted-foreground"
          data-testid="staff-support-handoffs-empty"
        >
          {emptyLabel}
        </div>
      ) : null}
    </section>
  );
}
