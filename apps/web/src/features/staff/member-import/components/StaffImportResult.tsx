'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import { statusOf, type Event, type Flow, type State } from '../staff-import-state';
import {
  ImportStatusCard,
  StatusTag,
  type CardTone,
  statusTone,
} from '@/components/membership/member-import-card';
import { useStaffImportText } from './use-staff-import-text';
import { MemberImportDetails } from '@/components/membership/member-import-details';

/** One tone for several lists: whatever needs attention first. */
function toneOf(statuses: readonly string[]): CardTone {
  const tones = statuses.map(statusTone);
  if (tones.includes('warning')) return 'warning';
  return tones.length > 0 && tones.every(tone => tone === 'success') ? 'success' : 'info';
}

/** A recorded result. Every status comes from the shared map, as in the history below it. */
export function ResultCard({
  state,
  flow,
  dispatch,
}: Readonly<{
  state: State;
  flow: Extract<Flow, { at: 'done' }>;
  dispatch: Dispatch<Event>;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const statuses = flow.listIds.map(id => statusOf(state, id));
  const current = [...new Set(statuses)];
  const lists = flow.listIds.map(id => ({
    id,
    status: statusOf(state, id),
    shown: state.scope.lists?.submissions.find(item => item.listId === id),
  }));
  return (
    <ImportStatusCard
      testId={`staff-import-result-${flow.kind}`}
      illustrated
      tone={toneOf(statuses)}
      title={t(`result.${flow.kind}.title`)}
      text={t(`result.${flow.kind}.text`)}
    >
      <div className="flex flex-wrap gap-2">
        {current.map(status => (
          <StatusTag key={status} tone={statusTone(status)}>
            {text.status(status)}
          </StatusTag>
        ))}
      </div>
      <MemberImportDetails title={t('receipt')} testId="staff-import-receipt">
        <ul className="divide-y border-y">
          {lists.map(({ id, status, shown }) => (
            <li key={id} className="grid justify-items-start gap-2 py-4">
              {current.length > 1 && (
                <StatusTag tone={statusTone(status)}>{text.status(status)}</StatusTag>
              )}
              {shown && (
                <p>
                  {text.target(shown.label)} · {t('history.rows')}: {text.number(shown.rowCount)}
                </p>
              )}
            </li>
          ))}
        </ul>
        {statuses.includes('rejected') && <p>{t('rejectedHelp')}</p>}
        <p className="type-small">{t('noActivation')}</p>
        <Button
          type="button"
          variant="ghost"
          data-testid="staff-import-check-another"
          onClick={() => dispatch({ type: 'leave', confirmed: false })}
        >
          {t('checkAnother')}
        </Button>
      </MemberImportDetails>
    </ImportStatusCard>
  );
}
