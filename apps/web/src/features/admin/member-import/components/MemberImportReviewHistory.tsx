'use client';

import { statusTone, StatusTag } from '@/components/membership/member-import-card';
import { MemberImportEmpty } from '@/components/membership/member-import-empty';
import type { ImportAct } from '@/components/membership/use-member-import-act';
import { MemberImportPages } from '@/components/membership/member-import-pages';
import { MemberImportRows } from '@/components/membership/member-import-rows';
import { useTranslations } from 'next-intl';
import { Fragment, useId } from 'react';
import type { ReviewItem } from '../review/review-contract';
import { statusOf, type Event, type State } from '../review/review-state';
import { Instant } from './ReviewQueue';
import { useOwnFacts } from './ReviewResult';
import { useReviewText } from './use-review-text';

type ItemsProps = Readonly<{ state: State; items: readonly ReviewItem[] }>;

/** The current status, and beside it the receipt that only its own decider gets. */
function Status({ state, item }: Readonly<{ state: State; item: ReviewItem }>) {
  const text = useReviewText();
  const ownFacts = useOwnFacts();
  const shared = useTranslations('sponsors.memberImportStaff');
  const status = statusOf(state, item);
  return (
    <div className="grid justify-items-start gap-2">
      <StatusTag tone={statusTone(status)}>{text.status(status)}</StatusTag>
      {status === 'rejected' && <p className="type-small">{shared('rejectedHelp')}</p>}
      {ownFacts(item.own).map(({ label, value }) => (
        <p key={label} className="type-small">
          {label}: {value}
        </p>
      ))}
    </div>
  );
}

function Items({ state, items }: ItemsProps) {
  const t = useTranslations('sponsors.memberImportReview.history');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  return (
    <MemberImportRows
      caption={t('caption')}
      named
      panel
      tableClassName="[overflow-wrap:break-word]"
      columns={[
        { label: shared('history.target') },
        { label: shared('history.rows') },
        { label: shared('history.submitted') },
        { label: t('decided') },
        { label: shared('history.status'), className: 'w-2/5' },
      ]}
      rows={items.map(item => ({
        key: item.listId,
        testId: 'import-review-history-row',
        cells: [
          <Fragment key="target">
            {text.target(item.label)}
            <span className="type-small block font-normal">{item.entityName}</span>
          </Fragment>,
          text.number(item.rowCount),
          <Instant key="submitted" value={item.submittedAt} />,
          item.decidedAt ? <Instant key="decided" value={item.decidedAt} /> : '—',
          <Status key="status" state={state} item={item} />,
        ],
      }))}
    />
  );
}

/** Decided lists under the live delegations, newest first. */
export function MemberImportReviewHistory({
  state,
  dispatch,
  asking,
}: Readonly<{ state: State; dispatch: ImportAct<Event>; asking: boolean }>) {
  const t = useTranslations('sponsors.memberImportReview.history');
  const id = useId();
  const { lists, pages, read } = state.scope;
  if (!lists?.assigned) return null;
  return (
    <section
      aria-labelledby={id}
      aria-busy={read === 'refreshing'}
      className="w-full min-w-0 space-y-4"
    >
      <h2 id={id}>{t('title')}</h2>
      {lists.history.length === 0 ? (
        <MemberImportEmpty testId="import-review-history-empty">{t('empty')}</MemberImportEmpty>
      ) : (
        <Items state={state} items={lists.history} />
      )}
      <MemberImportPages<Event>
        label={t('title')}
        page={pages.historyPage}
        more={lists.moreHistory}
        busy={asking || read !== 'ready'}
        dispatch={dispatch}
        toEvent={historyPage => ({ type: 'page', pages: { historyPage } })}
      />
    </section>
  );
}
