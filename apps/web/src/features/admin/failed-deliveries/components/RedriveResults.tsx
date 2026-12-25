'use client';

import { useTranslations } from 'next-intl';
import { createContext, useContext, useState, type ReactNode } from 'react';

export type RedriveOutcome = 'sent' | 'conflict' | 'error' | 'unconfirmed';

const ReportContext = createContext<(outcome: RedriveOutcome) => void>(() => undefined);

export const useReportRedrive = () => useContext(ReportContext);

/**
 * Owns the "send again" result for the whole screen. The live regions stay mounted outside the
 * rows, so the message survives the refresh that removes the retried row (or empties the list).
 */
export function RedriveResults({ children }: Readonly<{ children: ReactNode }>) {
  const t = useTranslations('admin.failedDeliveries');
  const [outcome, setOutcome] = useState<RedriveOutcome | null>(null);
  return (
    <ReportContext.Provider value={setOutcome}>
      <div aria-live="polite" role="status" data-testid="failed-deliveries-result">
        {outcome === 'sent' && t('redrive_sent')}
        {outcome === 'conflict' && t('redrive_conflict')}
      </div>
      <div role="alert" data-testid="failed-deliveries-result-error">
        {outcome === 'error' && t('redrive_error')}
        {outcome === 'unconfirmed' && t('redrive_unconfirmed')}
      </div>
      {children}
    </ReportContext.Provider>
  );
}
