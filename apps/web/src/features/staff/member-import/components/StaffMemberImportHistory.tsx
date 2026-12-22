'use client';

import { MemberImportTable } from '@/components/membership/member-import-table';
import { useMediaQuery } from '@/hooks/use-media-query';
import { toPilotDateTimeAttribute } from '@/lib/utils/date';
import { Button, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, type Dispatch } from 'react';
import type { StaffImports, StaffSubmission } from '../staff-import-contract';
import { canCorrect, statusOf, type Event, type State } from '../staff-import-state';
import { Facts, StatusTag, statusTone } from '@/components/membership/member-import-card';
import { useStaffImportText } from './use-staff-import-text';

type Props = Readonly<{ state: State; dispatch: Dispatch<Event> }>;

function Instant({ value }: Readonly<{ value: string }>) {
  const text = useStaffImportText();
  return <time dateTime={toPilotDateTimeAttribute(value)}>{text.instant(value)}</time>;
}

function Status({ state, item, dispatch }: Props & Readonly<{ item: StaffSubmission }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const status = statusOf(state, item.listId);
  return (
    <div className="space-y-2">
      <StatusTag tone={statusTone(status)}>{text.status(status)}</StatusTag>
      {status === 'rejected' && <p>{t('rejectedHelp')}</p>}
      {canCorrect(state, item) && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          data-testid="staff-import-correct"
          onClick={() => dispatch({ type: 'correct', listId: item.listId })}
        >
          {t('correct')}
        </Button>
      )}
    </div>
  );
}

function HistoryCards({
  state,
  dispatch,
  items,
}: Props & Readonly<{ items: StaffImports['submissions'] }>) {
  const t = useTranslations('sponsors.memberImportStaff.history');
  const text = useStaffImportText();
  return (
    <ul className="space-y-3">
      {items.map(item => (
        <li
          key={item.listId}
          data-testid="staff-import-history-row"
          className="space-y-3 rounded-2xl border border-border bg-card p-4"
        >
          <h3>{text.target(item.label)}</h3>
          <Status state={state} item={item} dispatch={dispatch} />
          <Facts
            items={[
              { label: t('rows'), value: text.number(item.rowCount) },
              { label: t('submitted'), value: <Instant value={item.submittedAt} /> },
              { label: t('verified'), value: <Instant value={item.verifiedAt} /> },
            ]}
          />
        </li>
      ))}
    </ul>
  );
}

function HistoryTable({
  state,
  dispatch,
  items,
}: Props & Readonly<{ items: StaffImports['submissions'] }>) {
  const t = useTranslations('sponsors.memberImportStaff.history');
  const text = useStaffImportText();
  return (
    <MemberImportTable caption={t('caption')} className="[overflow-wrap:break-word]">
      <TableHeader>
        <TableRow>
          <TableHead>{t('target')}</TableHead>
          <TableHead>{t('rows')}</TableHead>
          <TableHead>{t('submitted')}</TableHead>
          <TableHead>{t('verified')}</TableHead>
          <TableHead className="w-1/3">{t('status')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map(item => (
          <TableRow key={item.listId} data-testid="staff-import-history-row">
            <TableHead scope="row" className="h-auto p-2 text-foreground">
              {text.target(item.label)}
            </TableHead>
            <TableCell>{text.number(item.rowCount)}</TableCell>
            <TableCell>
              <Instant value={item.submittedAt} />
            </TableCell>
            <TableCell>
              <Instant value={item.verifiedAt} />
            </TableCell>
            <TableCell>
              <Status state={state} item={item} dispatch={dispatch} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </MemberImportTable>
  );
}

/** The actor's own submissions with their shared current status. Cards on phones, else a table. */
export function StaffMemberImportHistory({ state, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportStaff.history');
  const id = useId();
  const wide = useMediaQuery('(min-width: 768px)');
  const { lists: list, pages: page, read } = state.scope;
  if (!list) return null;
  const busy = read === 'refreshing';
  const Items = wide ? HistoryTable : HistoryCards;
  return (
    <section
      aria-labelledby={id}
      aria-busy={busy}
      className="mx-auto w-full min-w-0 max-w-[48rem] space-y-4"
    >
      <h2 id={id}>{t('title')}</h2>
      {list.submissions.length === 0 ? (
        <p data-testid="staff-import-history-empty" className="text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <Items state={state} dispatch={dispatch} items={list.submissions} />
      )}
      {(page > 1 || list.hasMore) && (
        <nav aria-label={t('title')} className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={busy || page === 1}
            onClick={() => dispatch({ type: 'page', page: page - 1 })}
          >
            {t('previous')}
          </Button>
          <span>{t('page', { page })}</span>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !list.hasMore}
            onClick={() => dispatch({ type: 'page', page: page + 1 })}
          >
            {t('next')}
          </Button>
        </nav>
      )}
    </section>
  );
}
