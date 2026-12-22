'use client';

import {
  Facts,
  ImportStatusCard,
  statusTone,
  StatusTag,
} from '@/components/membership/member-import-card';
import { toPilotDateTimeAttribute } from '@/lib/utils/date';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import type { ReviewItem } from '../review/review-contract';
import { canSend, queueOf, type Event, type Flow, type State } from '../review/review-state';
import { ReviewNote } from './ReviewNote';
import { ReviewPages } from './ReviewPages';
import { useReviewText } from './use-review-text';

export function Instant({ value }: Readonly<{ value: string }>) {
  const text = useReviewText();
  return <time dateTime={toPilotDateTimeAttribute(value)}>{text.instant(value)}</time>;
}

/** What identifies a list for the reviewer: no person, payment reference or file name. */
export function useListFacts() {
  const t = useTranslations('sponsors.memberImportReview');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  return (item: ReviewItem) => [
    { label: shared('entity'), value: item.entityName },
    { label: shared('history.rows'), value: text.number(item.rowCount) },
    { label: shared('history.submitted'), value: <Instant value={item.submittedAt} /> },
    { label: t('version'), value: item.version },
  ];
}

function QueueItem({
  item,
  disabled,
  dispatch,
}: Readonly<{ item: ReviewItem; disabled: boolean; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  const facts = useListFacts();
  const target = text.target(item.label);
  // Two lists of one target differ only by their rows and their time, so the name says both. It
  // starts with the visible label.
  const name = [
    t('queue.open'),
    target,
    text.number(item.rowCount),
    text.instant(item.submittedAt),
  ].join(' · ');
  return (
    <li
      data-testid="import-review-queue-item"
      className="space-y-3 rounded-2xl border border-[hsl(var(--info-border))] bg-card p-4"
    >
      <StatusTag tone={statusTone('pending')}>{text.status('pending')}</StatusTag>
      <h3>{target}</h3>
      <Facts items={facts(item)} />
      <Button
        type="button"
        className="w-full"
        aria-label={name}
        data-testid="import-review-open"
        disabled={disabled}
        onClick={() => dispatch({ type: 'open', listId: item.listId })}
      >
        {t('queue.open')}
      </Button>
    </li>
  );
}

/** The lists that wait for a decision, oldest first. */
export function ReviewQueue({
  state,
  flow,
  dispatch,
}: Readonly<{
  state: State;
  flow: Extract<Flow, { at: 'queue' }>;
  dispatch: Dispatch<Event>;
}>) {
  const t = useTranslations('sponsors.memberImportReview.queue');
  const items = queueOf(state);
  return (
    <ImportStatusCard
      testId="import-review-queue"
      title={t('title')}
      text={
        <>
          {flow.note && <ReviewNote note={flow.note} />}
          {items.length === 0 && <p data-testid="import-review-queue-empty">{t('empty')}</p>}
        </>
      }
    >
      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map(item => (
            <QueueItem
              key={item.listId}
              item={item}
              disabled={!canSend(state)}
              dispatch={dispatch}
            />
          ))}
        </ul>
      )}
      <ReviewPages
        label={t('title')}
        page={state.scope.pages.pendingPage}
        more={state.scope.lists?.morePending ?? false}
        busy={state.scope.read !== 'ready'}
        onPage={pendingPage => dispatch({ type: 'page', pages: { pendingPage } })}
      />
    </ImportStatusCard>
  );
}
