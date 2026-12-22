'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import { viewOf, type Event, type ImportRequest, type State } from '../staff-import-state';
import { ImportStatusCard } from '@/components/membership/member-import-card';
import { ChooseCard } from './StaffImportChoose';
import { ConfirmCard } from './StaffImportConfirm';
import { BlockedCard } from './StaffImportDiagnostics';
import { ExpiredCard, OpenCard } from './StaffImportRecovery';
import { ResultCard } from './StaffImportResult';
import { useStaffImportText } from './use-staff-import-text';

export const WORK = {
  check: 'checking',
  renew: 'checking',
  submit: 'submitting',
  outcome: 'checkingOutcome',
} as const satisfies Partial<Record<ImportRequest['kind'], string>>;

export function RetryCard({
  testId,
  title,
  dispatch,
}: Readonly<{ testId: string; title: string; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  return (
    <ImportStatusCard
      testId={testId}
      title={title}
      actions={
        <Button
          type="button"
          variant="outline"
          data-import-retry=""
          onClick={() => dispatch({ type: 'retry' })}
        >
          {t('retry')}
        </Button>
      }
    />
  );
}

/** Exactly one card for the current view. */
export function StaffImportCard({
  state,
  dispatch,
}: Readonly<{ state: State; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const { flow, request } = state;
  const view = viewOf(state);
  if (view === 'loading') {
    return <ImportStatusCard testId="staff-import-loading" title={t('loading')} busy />;
  }
  if (view === 'error' || view === 'refused') {
    return (
      <RetryCard
        testId={`staff-import-${view}`}
        title={view === 'refused' ? t('result.refused.title') : t('loadError')}
        dispatch={dispatch}
      />
    );
  }
  if (view === 'noAssignment') {
    const dropped = flow.at === 'choose' && flow.note === 'openDropped';
    return (
      <ImportStatusCard
        testId="staff-import-no-assignment"
        title={t('noAssignment')}
        text={
          <>
            {dropped && <p>{text.note('openDropped').text}</p>}
            <p>{t('noAssignmentHelp')}</p>
          </>
        }
      />
    );
  }
  if (request && request.kind !== 'verify') {
    const { file } = request.kind === 'check' ? request.source : request.original;
    return (
      <ImportStatusCard
        testId="staff-import-pending"
        title={t(WORK[request.kind])}
        text={file.name}
        busy
      />
    );
  }
  switch (flow.at) {
    case 'choose':
      return <ChooseCard state={state} flow={flow} dispatch={dispatch} />;
    case 'blocked':
      return <BlockedCard flow={flow} dispatch={dispatch} />;
    case 'done':
      return <ResultCard state={state} flow={flow} dispatch={dispatch} />;
    case 'attempt': {
      const { attempt, proof } = flow;
      if (proof) {
        // Other groups are another confirmation, so the self-verification starts empty.
        return (
          <ConfirmCard
            key={JSON.stringify(attempt.groups)}
            state={state}
            attempt={attempt}
            proof={proof}
            dispatch={dispatch}
          />
        );
      }
      const Card = attempt.unresolved ? OpenCard : ExpiredCard;
      return <Card flow={flow} dispatch={dispatch} />;
    }
  }
}
