'use client';

import { ImportStatusCard } from '@/components/membership/member-import-card';
import { MemberImportEmpty } from '@/components/membership/member-import-empty';
import type { ImportAct } from '@/components/membership/use-member-import-act';
import { MemberImportPages } from '@/components/membership/member-import-pages';
import { OfficeNextAction } from '@/components/office/office-next-action';
import { toPilotDateTimeAttribute } from '@/lib/utils/date';
import { Button, RowList, Status } from '@interdomestik/ui';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import type { ReviewItem } from '../review/review-contract';
import { canSend, queueOf, type Event, type Flow, type State } from '../review/review-state';
import { ReviewNote } from './ReviewNote';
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
  const shared = useTranslations('sponsors.memberImportStaff');
  // The whole row is the button, and its text is its name: the action, the target, then the rows and
  // the time, which alone tell two lists of one target apart.
  return (
    <li data-testid="import-review-queue-item">
      <button
        type="button"
        data-slot="row"
        data-lines={2}
        data-testid="import-review-open"
        className="disabled:!bg-transparent disabled:!text-inherit"
        disabled={disabled}
        onClick={() => dispatch({ type: 'open', listId: item.listId })}
      >
        <span data-slot="row-text">
          <span className="sr-only">{t('queue.open')} · </span>
          <span data-slot="row-title">{text.target(item.label)}</span>
          <span data-slot="row-detail">
            {shared('history.rows')}: {text.number(item.rowCount)} · {shared('history.submitted')}:{' '}
            <Instant value={item.submittedAt} />
          </span>
          <span data-slot="row-detail">
            {item.entityName} · {t('version')}: {item.version}
          </span>
          <span className="mt-2 block">
            <Status tone="turn">{text.status('pending')}</Status>
          </span>
        </span>
        <ChevronRight data-slot="row-arrow" aria-hidden="true" />
      </button>
    </li>
  );
}

/** The lists that wait for a decision, oldest first. */
export function ReviewQueue({
  state,
  flow,
  dispatch,
  asking = false,
}: Readonly<{
  state: State;
  flow: Extract<Flow, { at: 'queue' }>;
  dispatch: ImportAct<Event>;
  asking?: boolean;
}>) {
  const t = useTranslations('sponsors.memberImportReview.queue');
  const text = useReviewText();
  const items = queueOf(state);
  const oldest = items[0];
  const page = state.scope.pages.pendingPage;
  const more = state.scope.lists?.morePending ?? false;
  return (
    <ImportStatusCard
      testId="import-review-queue"
      look="bare"
      title={t('title')}
      text={flow.note && <ReviewNote note={flow.note} />}
    >
      <OfficeNextAction testId="import-review-queue-next">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <strong className="text-3xl tabular-nums">{text.number(items.length)}</strong>
          {t(page === 1 && !more ? 'waiting' : 'waitingOnPage')}
        </p>
        {oldest && (
          <Button
            type="button"
            disabled={asking || !canSend(state)}
            onClick={() => dispatch({ type: 'open', listId: oldest.listId })}
          >
            {t('oldest')}
          </Button>
        )}
      </OfficeNextAction>
      {items.length === 0 && (
        <MemberImportEmpty testId="import-review-queue-empty">{t('empty')}</MemberImportEmpty>
      )}
      {items.length > 0 && (
        <div data-slot="card" className="border bg-card">
          <RowList>
            {items.map(item => (
              <QueueItem
                key={item.listId}
                item={item}
                disabled={asking || !canSend(state)}
                dispatch={dispatch}
              />
            ))}
          </RowList>
        </div>
      )}
      <MemberImportPages<Event>
        label={t('title')}
        page={page}
        more={more}
        busy={asking || state.scope.read !== 'ready'}
        dispatch={dispatch}
        toEvent={pendingPage => ({ type: 'page', pages: { pendingPage } })}
      />
    </ImportStatusCard>
  );
}
