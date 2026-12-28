'use client';

import { ImportRetryCard } from '@/components/membership/member-import-retry-card';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import { viewOf, type Event, type ImportRequest, type State } from '../staff-import-state';
import { ImportStatusCard } from '@/components/membership/member-import-card';
import { ChooseCard } from './StaffImportChoose';
import { ConfirmCard } from './StaffImportConfirm';
import { BlockedCard } from './StaffImportDiagnostics';
import { OpenCard } from './StaffImportRecovery';
import { ResultCard } from './StaffImportResult';

export const WORK = {
  check: 'checking',
  renew: 'checking',
  write: 'submitting',
  outcome: 'checkingOutcome',
} as const satisfies Partial<Record<ImportRequest['kind'], string>>;

/** Exactly one card for the current view. */
export function StaffImportCard({
  state,
  dispatch,
}: Readonly<{ state: State; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const { flow, request, owed } = state;
  const view = viewOf(state);
  if (view === 'loading') {
    return <ImportStatusCard testId="staff-import-loading" look="waiting" title={t('loading')} />;
  }
  if (view === 'error' || view === 'refused') {
    return (
      <ImportRetryCard
        testId={`staff-import-${view}`}
        title={view === 'refused' ? t('result.refused.title') : t('loadError')}
        // Without the history nothing can end an open submission, so the card says that it still waits.
        text={owed ? t('result.unknown.text') : undefined}
        onRetry={() => dispatch({ type: 'retry' })}
      />
    );
  }
  if (view === 'noAssignment') {
    return (
      <ImportStatusCard
        testId="staff-import-no-assignment"
        look="empty"
        title={t('noAssignment')}
        text={<p>{t('noAssignmentHelp')}</p>}
      />
    );
  }
  if (request) {
    const open = owed?.shown?.fileName;
    return (
      <ImportStatusCard
        testId="staff-import-pending"
        look="waiting"
        title={t(WORK[request.kind])}
        text={request.kind === 'check' ? request.source.file.name : open}
      />
    );
  }
  // A submission without a known outcome comes before every other card, also without an assignment.
  if (owed) {
    return owed.proof && owed.shown ? (
      <ConfirmCard
        state={state}
        checked={owed.shown}
        expiresAt={owed.proof.expiresAt}
        unresolved
        dispatch={dispatch}
      />
    ) : (
      <OpenCard owed={owed} dispatch={dispatch} />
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
  }
}
