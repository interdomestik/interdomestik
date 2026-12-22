'use client';

import { ImportStatusCard } from '@/components/membership/member-import-card';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import { viewOf, type Event, type ReviewRequest, type State } from '../review/review-state';
import { OpenCard, ReconfirmCard } from './ReviewAttempt';
import { ExpiredDetail, ReviewDetail } from './ReviewDetail';
import { ReviewNote } from './ReviewNote';
import { ReviewQueue } from './ReviewQueue';
import { ReviewResult } from './ReviewResult';

export const WORK = {
  load: 'queue.opening',
  prepare: 'dialog.sending',
  decide: 'dialog.sending',
  outcome: 'open.checking',
  renew: 'open.renewing',
} as const satisfies Partial<Record<ReviewRequest['kind'], string>>;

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
export function ReviewCard({
  state,
  dispatch,
}: Readonly<{ state: State; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportReview');
  const { flow, request } = state;
  const view = viewOf(state);
  if (view === 'loading') {
    return <ImportStatusCard testId="import-review-loading" title={t('loading')} busy />;
  }
  if (view === 'error' || view === 'refused') {
    return (
      <RetryCard
        testId={`import-review-${view}`}
        title={t(view === 'refused' ? 'refused' : 'loadError')}
        dispatch={dispatch}
      />
    );
  }
  if (view === 'noDelegation') {
    const dropped = flow.at === 'queue' && flow.note === 'openDropped';
    return (
      <ImportStatusCard
        testId="import-review-no-delegation"
        title={t('noDelegation')}
        text={
          <>
            {dropped && <ReviewNote note="openDropped" />}
            <p>{t('noDelegationHelp')}</p>
          </>
        }
      />
    );
  }
  if (view === 'busy' && request && request.kind !== 'verify') {
    return <ImportStatusCard testId="import-review-pending" title={t(WORK[request.kind])} busy />;
  }
  switch (flow.at) {
    case 'queue':
      return <ReviewQueue state={state} flow={flow} dispatch={dispatch} />;
    case 'detail':
      return flow.view ? (
        <ReviewDetail state={state} flow={flow} dispatch={dispatch} />
      ) : (
        <ExpiredDetail flow={flow} dispatch={dispatch} />
      );
    case 'attempt':
      return flow.proof ? (
        <ReconfirmCard state={state} flow={flow} dispatch={dispatch} />
      ) : (
        <OpenCard flow={flow} dispatch={dispatch} />
      );
    case 'done':
      return <ReviewResult state={state} flow={flow} dispatch={dispatch} />;
  }
}
