'use client';

import {
  Button,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useState, type Dispatch } from 'react';
import type { Attempt, Event, Proof, State } from '../staff-import-state';
import { Facts, ImportStatusCard } from './ImportStatusCard';
import { useStaffImportText } from './use-staff-import-text';

/**
 * The checked groups, the explicit self-verification and the one submit control. A renewed request
 * whose earlier submission is unresolved says so, and never says that nothing was submitted.
 */
export function ConfirmCard({
  state,
  attempt,
  proof,
  dispatch,
}: Readonly<{ state: State; attempt: Attempt; proof: Proof; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const [verified, setVerified] = useState(false);
  const verifyId = useId();
  const { groups, predecessor, unresolved } = attempt;
  const rows = groups.reduce((sum, group) => sum + group.rowCount, 0);
  const summary = t('eligible.summary', {
    rows: text.number(rows),
    groups: text.number(groups.length),
  });
  const entity = state.scope.list?.entities.find(({ id }) => id === attempt.entity)?.name ?? '';
  return (
    <ImportStatusCard
      testId="staff-import-eligible"
      tone={unresolved ? 'warning' : 'info'}
      title={t(unresolved ? 'reconfirm.title' : 'eligible.title')}
      text={
        <>
          <p>{unresolved ? t('reconfirm.text') : t('eligible.nothing')}</p>
          <p>{summary}</p>
        </>
      }
      actions={
        <>
          <Button
            type="button"
            data-testid="staff-import-submit"
            disabled={!verified || state.scope.read !== 'ready'}
            onClick={() => dispatch({ type: 'submit', verified })}
          >
            {t(unresolved ? 'reconfirm.submit' : 'submit')}
          </Button>
          {unresolved ? (
            <Button
              type="button"
              variant="outline"
              data-testid="staff-import-check-outcome"
              onClick={() => dispatch({ type: 'outcome' })}
            >
              {t('checkOutcome')}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              data-testid="staff-import-choose-other"
              onClick={() => dispatch({ type: 'leave', confirmed: false })}
            >
              {t('chooseOther')}
            </Button>
          )}
        </>
      }
    >
      <Facts
        items={[
          { label: t('fileName'), value: attempt.file.name },
          { label: t('entity'), value: entity },
          ...(predecessor ? [{ label: t('correction'), value: text.returned(predecessor) }] : []),
        ]}
      />
      {/* The two number columns are never narrower than their heading's longest word. */}
      <Table className="text-base">
        <TableCaption className="caption-top pb-2 text-start text-base">
          {t('eligible.caption')}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead className="h-auto w-1/4 py-2 [overflow-wrap:normal]">
              {t('eligible.position')}
            </TableHead>
            <TableHead className="h-auto py-2 [overflow-wrap:normal]">
              {t('eligible.group')}
            </TableHead>
            <TableHead className="h-auto w-1/4 py-2 [overflow-wrap:normal]">
              {t('eligible.rows')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map(group => (
            <TableRow key={group.position}>
              <TableCell>{text.number(group.position)}</TableCell>
              <TableHead scope="row" className="h-auto p-2 text-foreground">
                {text.target(group.label)}
              </TableHead>
              <TableCell>{text.number(group.rowCount)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p>{t('eligible.expires', { time: text.time(proof.expiresAt) })}</p>
      <label htmlFor={verifyId} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
        <input
          id={verifyId}
          type="checkbox"
          checked={verified}
          onChange={event => setVerified(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-[hsl(var(--primary))]"
        />
        <span>{t('verify')}</span>
      </label>
    </ImportStatusCard>
  );
}
