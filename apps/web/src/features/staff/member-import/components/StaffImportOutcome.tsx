'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import type { Attempt, Phase, ResultCode } from '../staff-import-requests';
import { useStaffImportText } from './StaffMemberImportHistory';

/** A heading that takes focus once per completed request, with its text announced politely. */
export function Outcome({
  title,
  text,
  focusRequest,
  testId,
  children,
}: Readonly<{
  title: string;
  text: string;
  focusRequest: number;
  testId: string;
  children?: React.ReactNode;
}>) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [focusRequest]);
  return (
    <section data-testid={testId} className="min-w-0 space-y-3 rounded-md border p-4">
      <h2
        ref={heading}
        tabIndex={-1}
        className="rounded-sm text-lg font-semibold focus-visible:outline-2 focus-visible:outline-ring"
      >
        {title}
      </h2>
      <p role="status" aria-live="polite" className="text-sm">
        {text}
      </p>
      {children}
    </section>
  );
}

const RENEWABLE: ReadonlySet<ResultCode> = new Set(['stillUnknown', 'stale', 'unavailable']);

export function ResultPanel({
  phase,
  focusRequest,
  onCheck,
  onRenew,
}: Readonly<{
  phase: Extract<Phase, { kind: 'result' }>;
  focusRequest: number;
  onCheck: (attempt: Attempt) => void;
  onRenew: (attempt: Attempt) => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const { code, attempt, lists } = phase;
  // After a lost acknowledgement the outcome comes first; renewal is offered once it stays open.
  const canCheck = attempt?.dispatched && code !== 'conflict';
  return (
    <Outcome
      testId={`staff-import-result-${code}`}
      title={t(`result.${code}.title`)}
      text={t(`result.${code}.text`)}
      focusRequest={focusRequest}
    >
      {lists.length > 0 && (
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {lists.map(item => (
            <li key={item.listId}>{t('current', { status: text.status(item.current) })}</li>
          ))}
        </ul>
      )}
      {attempt && (
        <div className="flex flex-wrap gap-3">
          {canCheck && (
            <Button
              type="button"
              data-testid="staff-import-check-outcome"
              onClick={() => onCheck(attempt)}
            >
              {t('checkOutcome')}
            </Button>
          )}
          {RENEWABLE.has(code) && (
            <Button
              type="button"
              variant="outline"
              data-testid="staff-import-renew"
              onClick={() => onRenew(attempt)}
            >
              {t('renew')}
            </Button>
          )}
        </div>
      )}
    </Outcome>
  );
}
