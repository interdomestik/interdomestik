'use client';

import { ImportStatusCard } from '@/components/membership/member-import-card';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import { viewOf, type Event, type ReviewRequest, type State } from '../review/review-state';
import { OpenCard, ReconfirmCard } from './ReviewAttempt';
import { ExpiredDetail, ReviewDetail } from './ReviewDetail';
import { ReviewQueue } from './ReviewQueue';
import { ReviewResult } from './ReviewResult';

export const WORK = {
  load: 'queue.opening',
  prepare: 'dialog.sending',
  write: 'dialog.sending',
  outcome: 'open.checking',
  renew: 'open.renewing',
} as const satisfies Partial<Record<ReviewRequest['kind'], string>>;

export function RetryCard({
  testId,
  title,
  text,
  beside = false,
  dispatch,
}: Readonly<{
  testId: string;
  title: string;
  text?: string;
  /** Beside the card it concerns: a red notice, not a page state. */
  beside?: boolean;
  dispatch: Dispatch<Event>;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  return (
    <ImportStatusCard
      testId={testId}
      look={beside ? 'failed' : 'error'}
      title={title}
      text={text}
      actions={
        <Button
          type="button"
          variant={beside ? 'outline' : undefined}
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
  const { flow, request, owed } = state;
  const view = viewOf(state);
  if (view === 'loading') {
    return <ImportStatusCard testId="import-review-loading" look="waiting" title={t('loading')} />;
  }
  if (view === 'error' || view === 'refused') {
    return (
      <RetryCard
        testId={`import-review-${view}`}
        title={t(view === 'refused' ? 'refused' : 'loadError')}
        // Without the lists nothing can end an open decision, so the card says that it still waits.
        text={owed ? t('open.unknown.text') : undefined}
        dispatch={dispatch}
      />
    );
  }
  if (view === 'noDelegation') {
    return (
      <ImportStatusCard
        testId="import-review-no-delegation"
        look="empty"
        title={t('noDelegation')}
        text={<p>{t('noDelegationHelp')}</p>}
      />
    );
  }
  if (view === 'busy' && request) {
    return (
      <ImportStatusCard
        testId="import-review-pending"
        look="waiting"
        title={t(WORK[request.kind])}
      />
    );
  }
  // A decision without a known outcome comes before every other card, also without a delegation.
  if (owed) {
    return owed.proof ? (
      <ReconfirmCard state={state} owed={owed} dispatch={dispatch} />
    ) : (
      <OpenCard owed={owed} dispatch={dispatch} />
    );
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
    case 'done':
      return <ReviewResult state={state} flow={flow} dispatch={dispatch} />;
  }
}
