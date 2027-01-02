'use client';

import { MemberImportEmpty } from '@/components/membership/member-import-empty';
import { MemberImportDetails } from '@/components/membership/member-import-details';
import type { ImportAct } from '@/components/membership/use-member-import-act';
import { MemberImportPages } from '@/components/membership/member-import-pages';
import { Facts, StatusTag, statusTone } from '@/components/membership/member-import-card';
import { toPilotDateTimeAttribute } from '@/lib/utils/date';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import type { StaffImports, StaffSubmission } from '../staff-import-contract';
import { canCorrect, statusOf, type Event, type State } from '../staff-import-state';
import { useStaffImportText } from './use-staff-import-text';

type Props = Readonly<{ state: State; dispatch: ImportAct<Event> }>;

function Instant({ value }: Readonly<{ value: string }>) {
  const text = useStaffImportText();
  return <time dateTime={toPilotDateTimeAttribute(value)}>{text.instant(value)}</time>;
}

function Correction({ state, item, dispatch }: Props & Readonly<{ item: StaffSubmission }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const status = statusOf(state, item.listId);
  return (
    <div className="grid justify-items-start gap-2">
      {status === 'rejected' && <p className="type-small">{t('rejectedHelp')}</p>}
      {canCorrect(state, item) && (
        <Button
          type="button"
          variant="outline"
          data-testid="staff-import-correct"
          onClick={() => dispatch({ type: 'correct', listId: item.listId })}
        >
          {t('correct')}
        </Button>
      )}
    </div>
  );
}

function Items({
  state,
  dispatch,
  items,
}: Props & Readonly<{ items: StaffImports['submissions'] }>) {
  const t = useTranslations('sponsors.memberImportStaff.history');
  const text = useStaffImportText();
  return (
    <ul data-slot="card" className="divide-y border bg-card px-4 [overflow-wrap:anywhere]">
      {items.map(item => {
        const status = statusOf(state, item.listId);
        return (
          <li key={item.listId}>
            <MemberImportDetails
              testId="staff-import-history-row"
              title={
                <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span>{text.target(item.label)}</span>
                  <StatusTag tone={statusTone(status)}>{text.status(status)}</StatusTag>
                </span>
              }
            >
              <div className="grid gap-3 pb-4">
                <Facts
                  items={[
                    { label: t('rows'), value: text.number(item.rowCount) },
                    { label: t('submitted'), value: <Instant value={item.submittedAt} /> },
                    { label: t('verified'), value: <Instant value={item.verifiedAt} /> },
                  ]}
                />
                <Correction state={state} item={item} dispatch={dispatch} />
              </div>
            </MemberImportDetails>
          </li>
        );
      })}
    </ul>
  );
}

/** The actor's own submissions with their shared current status. */
export function StaffMemberImportHistory({
  state,
  dispatch,
  asking,
}: Props & Readonly<{ asking: boolean }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const id = useId();
  const { lists: list, pages: page, read } = state.scope;
  if (!list) return null;
  const busy = read === 'refreshing';
  const empty = list.submissions.length === 0;
  return (
    <section aria-labelledby={id} aria-busy={busy || asking} className="w-full min-w-0 space-y-4">
      <h2 id={id}>{t('history.title')}</h2>
      {!empty && <Items state={state} dispatch={dispatch} items={list.submissions} />}
      {empty && busy && (
        <p data-testid="staff-import-history-pending" className="type-small">
          {t('refreshing')}
        </p>
      )}
      {/* An unresolved write may already stand on the server: nobody may call that empty. */}
      {empty && read === 'ready' && !state.owed && (
        <MemberImportEmpty testId="staff-import-history-empty">
          {t('history.empty')}
        </MemberImportEmpty>
      )}
      <MemberImportPages<Event>
        label={t('history.title')}
        page={page}
        more={list.hasMore}
        busy={busy || asking}
        dispatch={dispatch}
        toEvent={next => ({ type: 'page', page: next })}
      />
    </section>
  );
}
