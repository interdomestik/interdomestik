'use client';

import { MemberImportRows } from '@/components/membership/member-import-rows';
import { CANCEL_IMPORT_ASK, type ImportAct } from '@/components/membership/use-member-import-act';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import type { Checked, Event, State } from '../staff-import-state';
import { Facts, ImportStatusCard } from '@/components/membership/member-import-card';
import { useStaffImportText } from './use-staff-import-text';

/**
 * The checked groups, the explicit self-verification and the one submit control. A renewed request
 * whose earlier submission is unresolved says so, and never says that nothing was submitted.
 */
export function ConfirmCard({
  state,
  checked,
  expiresAt,
  unresolved,
  dispatch,
  asking,
}: Readonly<{
  state: State;
  checked: Checked;
  expiresAt: number;
  unresolved: boolean;
  dispatch: ImportAct<Event>;
  asking: boolean;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const [verified, setVerified] = useState(false);
  const verification = useRef<HTMLInputElement>(null);
  const verifyId = useId();
  const { groups, predecessor } = checked;
  const rows = groups.reduce((sum, group) => sum + group.rowCount, 0);
  const summary = t('eligible.summary', {
    rows: text.number(rows),
    groups: text.number(groups.length),
  });
  const { lists } = state.scope;
  const entity = lists?.entities.find(({ id }) => id === checked.entity)?.name ?? '';
  const returned = lists?.submissions.find(({ listId }) => listId === predecessor);
  return (
    <>
      <ImportStatusCard
        testId="staff-import-eligible"
        illustrated
        look={unresolved ? 'notice' : 'panel'}
        tone={unresolved ? 'warning' : 'info'}
        title={t(unresolved ? 'reconfirm.title' : 'eligible.title')}
        text={
          <>
            <p>{unresolved ? t('reconfirm.text') : t('eligible.nothing')}</p>
            {/* The table repeats the sums; without this line a phone shows the submit control too. */}
            {!unresolved && <p>{summary}</p>}
          </>
        }
        actions={
          <>
            <Button
              type="button"
              data-testid="staff-import-submit"
              disabled={asking || !verified || state.scope.read !== 'ready'}
              onClick={() =>
                dispatch(() =>
                  verification.current?.checked ? { type: 'submit', verified: true } : null
                )
              }
            >
              {t(unresolved ? 'reconfirm.submit' : 'steps.send')}
            </Button>
            {unresolved && (
              <Button
                type="button"
                variant="ghost"
                data-testid="staff-import-check-outcome"
                disabled={asking}
                onClick={() => dispatch({ type: 'outcome' })}
              >
                {t('checkOutcome')}
              </Button>
            )}
          </>
        }
      >
        <Facts
          items={[
            { label: t('fileName'), value: checked.fileName },
            { label: t('entity'), value: entity },
            ...(predecessor
              ? [
                  {
                    label: t('correction'),
                    value: returned ? text.returned(returned) : t('correctionElsewhere'),
                  },
                ]
              : []),
          ]}
        />
        {/* The two number columns are never narrower than their heading's longest word. */}
        <MemberImportRows
          caption={t('eligible.caption')}
          columns={[
            { label: t('eligible.position'), className: 'w-1/4' },
            { label: t('eligible.group') },
            { label: t('eligible.rows'), className: 'w-1/4' },
          ]}
          rows={groups.map(group => ({
            key: String(group.position),
            title: `${t('eligible.position')} ${text.number(group.position)}`,
            cells: [
              text.number(group.position),
              text.target(group.label),
              text.number(group.rowCount),
            ],
          }))}
        />
        <p>{t('eligible.expires', { time: text.time(expiresAt) })}</p>
        <label htmlFor={verifyId} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
          <input
            ref={verification}
            id={verifyId}
            type="checkbox"
            checked={verified}
            onChange={event => {
              setVerified(event.currentTarget.checked);
              dispatch(CANCEL_IMPORT_ASK);
            }}
            className="size-6 shrink-0 accent-[hsl(var(--primary))]"
          />
          <span>{t('verify')}</span>
        </label>
      </ImportStatusCard>
      {!unresolved && (
        <Button
          type="button"
          variant="ghost"
          data-testid="staff-import-choose-other"
          onClick={() => dispatch({ type: 'leave', confirmed: false })}
        >
          {t('chooseOther')}
        </Button>
      )}
    </>
  );
}
