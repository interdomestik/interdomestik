'use client';

import { Facts, ImportStatusCard, statusTone } from '@/components/membership/member-import-card';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import type { ReviewItem } from '../review/review-contract';
import { ownOf, statusOf, type Event, type Flow, type State } from '../review/review-state';
import { useReviewText } from './use-review-text';

/** The actor's own receipt of a list, when the last authorized answer still shows it. */
export function useOwnFacts() {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  return (own: ReviewItem['own']) =>
    own
      ? [
          { label: t('result.recordedAs'), value: text.status(own.recorded) },
          ...(own.reason ? [{ label: t('ownReason'), value: text.reason(own.reason) }] : []),
        ]
      : [];
}

/** The terminal state of one list, by this actor or by a peer. It never names who decided. */
export function ReviewResult({
  state,
  flow,
  dispatch,
}: Readonly<{
  state: State;
  flow: Extract<Flow, { at: 'done' }>;
  dispatch: Dispatch<Event>;
}>) {
  const t = useTranslations('sponsors.memberImportReview');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  const ownFacts = useOwnFacts();
  const status = statusOf(state, flow.item);
  return (
    <ImportStatusCard
      testId={`import-review-result-${flow.kind}`}
      tone={statusTone(status)}
      tag={text.status(status)}
      title={t(`result.${flow.kind}`)}
      actions={
        <Button
          type="button"
          data-testid="import-review-next"
          onClick={() => dispatch({ type: 'leave', confirmed: false })}
        >
          {t('result.next')}
        </Button>
      }
    >
      <Facts
        items={[
          { label: shared('history.target'), value: text.target(flow.item.label) },
          { label: shared('history.rows'), value: text.number(flow.item.rowCount) },
          ...ownFacts(ownOf(state, flow.item)),
        ]}
      />
      {status === 'approved' && <p>{t('result.noActivation')}</p>}
      {status === 'rejected' && <p>{shared('rejectedHelp')}</p>}
    </ImportStatusCard>
  );
}
