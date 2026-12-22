'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import { viewOf, type Event, type ImportRequest, type State } from '../staff-import-state';
import { ImportStatusCard } from '@/components/membership/member-import-card';
import { ChooseCard } from './StaffImportChoose';
import { ConfirmCard } from './StaffImportConfirm';
import { BlockedCard } from './StaffImportDiagnostics';
import { OpenCard } from './StaffImportRecovery';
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
  if (request) {
    const open = flow.at === 'attempt' ? flow.attempt.shown?.fileName : undefined;
    return (
      <ImportStatusCard
        testId="staff-import-pending"
        title={t(WORK[request.kind])}
        text={request.kind === 'check' ? request.source.file.name : open}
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
    case 'checked': {
      const { source, ready } = flow;
      const checked = {
        fileName: source.file.name,
        entity: source.entity,
        predecessor: source.predecessor?.listId ?? null,
        groups: ready.groups,
      };
      return (
        <ConfirmCard
          state={state}
          checked={checked}
          expiresAt={ready.expiresAt}
          unresolved={false}
          dispatch={dispatch}
        />
      );
    }
    case 'attempt':
      return flow.proof && flow.attempt.shown ? (
        <ConfirmCard
          state={state}
          checked={flow.attempt.shown}
          expiresAt={flow.proof.expiresAt}
          unresolved
          dispatch={dispatch}
        />
      ) : (
        <OpenCard flow={flow} dispatch={dispatch} />
      );
  }
}
