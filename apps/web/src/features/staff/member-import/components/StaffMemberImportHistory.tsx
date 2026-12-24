'use client';

import { MemberImportEmpty } from '@/components/membership/member-import-empty';
import { MemberImportPages } from '@/components/membership/member-import-pages';
import { MemberImportRows } from '@/components/membership/member-import-rows';
import { toPilotDateTimeAttribute } from '@/lib/utils/date';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, type Dispatch } from 'react';
import type { StaffImports, StaffSubmission } from '../staff-import-contract';
import { canCorrect, statusOf, type Event, type State } from '../staff-import-state';
import { StatusTag, statusTone } from '@/components/membership/member-import-card';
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
    <div className="grid justify-items-start gap-2">
      <StatusTag tone={statusTone(status)}>{text.status(status)}</StatusTag>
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
    <MemberImportRows
      caption={t('caption')}
      named
      panel
      tableClassName="[overflow-wrap:break-word]"
      columns={[
        { label: t('target') },
        { label: t('rows') },
        { label: t('submitted') },
        { label: t('verified') },
        { label: t('status'), className: 'w-1/3' },
      ]}
      rows={items.map(item => ({
        key: item.listId,
        testId: 'staff-import-history-row',
        cells: [
          text.target(item.label),
          text.number(item.rowCount),
          <Instant key="submitted" value={item.submittedAt} />,
          <Instant key="verified" value={item.verifiedAt} />,
          <Status key="status" state={state} item={item} dispatch={dispatch} />,
        ],
      }))}
    />
  );
}

/** The actor's own submissions with their shared current status. */
export function StaffMemberImportHistory({ state, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportStaff.history');
  const id = useId();
  const { lists: list, pages: page, read } = state.scope;
  if (!list) return null;
  const busy = read === 'refreshing';
  return (
    <section aria-labelledby={id} aria-busy={busy} className="w-full min-w-0 space-y-4">
      <h2 id={id}>{t('title')}</h2>
      {list.submissions.length === 0 ? (
        <MemberImportEmpty testId="staff-import-history-empty">{t('empty')}</MemberImportEmpty>
      ) : (
        <Items state={state} dispatch={dispatch} items={list.submissions} />
      )}
      <MemberImportPages
        label={t('title')}
        page={page}
        more={list.hasMore}
        busy={busy}
        onPage={next => dispatch({ type: 'page', page: next })}
      />
    </section>
  );
}
