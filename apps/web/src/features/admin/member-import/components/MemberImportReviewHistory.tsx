'use client';

import { Facts, statusTone, StatusTag } from '@/components/membership/member-import-card';
import { MemberImportTable } from '@/components/membership/member-import-table';
import { useMediaQuery } from '@/hooks/use-media-query';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, type Dispatch } from 'react';
import type { ReviewItem } from '../review/review-contract';
import { statusOf, type Event, type State } from '../review/review-state';
import { ReviewPages } from './ReviewPages';
import { Instant } from './ReviewQueue';
import { useOwnFacts } from './ReviewResult';
import { useReviewText } from './use-review-text';

type Items = Readonly<{ state: State; items: readonly ReviewItem[] }>;

/** The current status, and beside it the receipt that only its own decider gets. */
function Status({ state, item }: Readonly<{ state: State; item: ReviewItem }>) {
  const text = useReviewText();
  const ownFacts = useOwnFacts();
  const shared = useTranslations('sponsors.memberImportStaff');
  const status = statusOf(state, item);
  return (
    <div className="space-y-2">
      <StatusTag tone={statusTone(status)}>{text.status(status)}</StatusTag>
      {status === 'rejected' && <p>{shared('rejectedHelp')}</p>}
      {item.own && <Facts items={ownFacts(item.own)} />}
    </div>
  );
}

function HistoryCards({ state, items }: Items) {
  const t = useTranslations('sponsors.memberImportReview.history');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  return (
    <ul className="space-y-3">
      {items.map(item => (
        <li
          key={item.listId}
          data-testid="import-review-history-row"
          className="space-y-3 rounded-2xl border border-border bg-card p-4"
        >
          <h3>{text.target(item.label)}</h3>
          <Status state={state} item={item} />
          <Facts
            items={[
              { label: shared('entity'), value: item.entityName },
              { label: shared('history.rows'), value: text.number(item.rowCount) },
              { label: shared('history.submitted'), value: <Instant value={item.submittedAt} /> },
              ...(item.decidedAt
                ? [{ label: t('decided'), value: <Instant value={item.decidedAt} /> }]
                : []),
            ]}
          />
        </li>
      ))}
    </ul>
  );
}

function HistoryTable({ state, items }: Items) {
  const t = useTranslations('sponsors.memberImportReview.history');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  return (
    <MemberImportTable caption={t('caption')} className="[overflow-wrap:break-word]">
      <TableHeader>
        <TableRow>
          <TableHead>{shared('history.target')}</TableHead>
          <TableHead>{shared('history.rows')}</TableHead>
          <TableHead>{shared('history.submitted')}</TableHead>
          <TableHead>{t('decided')}</TableHead>
          <TableHead className="w-2/5">{shared('history.status')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map(item => (
          <TableRow key={item.listId} data-testid="import-review-history-row">
            <TableHead scope="row" className="h-auto p-2 text-foreground">
              {text.target(item.label)}
              <span className="block font-normal text-muted-foreground">{item.entityName}</span>
            </TableHead>
            <TableCell>{text.number(item.rowCount)}</TableCell>
            <TableCell>
              <Instant value={item.submittedAt} />
            </TableCell>
            <TableCell>{item.decidedAt ? <Instant value={item.decidedAt} /> : '—'}</TableCell>
            <TableCell>
              <Status state={state} item={item} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </MemberImportTable>
  );
}

/** Decided lists under the live delegations, newest first. Cards on phones, else a table. */
export function MemberImportReviewHistory({
  state,
  dispatch,
}: Readonly<{ state: State; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportReview.history');
  const id = useId();
  const wide = useMediaQuery('(min-width: 768px)');
  const { lists, pages, read } = state.scope;
  if (!lists?.assigned) return null;
  const Items = wide ? HistoryTable : HistoryCards;
  return (
    <section
      aria-labelledby={id}
      aria-busy={read === 'refreshing'}
      className="mx-auto w-full min-w-0 max-w-[48rem] space-y-4"
    >
      <h2 id={id}>{t('title')}</h2>
      {lists.history.length === 0 ? (
        <p data-testid="import-review-history-empty" className="text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <Items state={state} items={lists.history} />
      )}
      <ReviewPages
        label={t('title')}
        page={pages.historyPage}
        more={lists.moreHistory}
        busy={read !== 'ready'}
        onPage={historyPage => dispatch({ type: 'page', pages: { historyPage } })}
      />
    </section>
  );
}
