'use client';

import { Facts, ImportStatusCard } from '@/components/membership/member-import-card';
import { MemberImportTable } from '@/components/membership/member-import-table';
import { Button, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import type { Evidence } from '../review/review-contract';
import { canSend, type Event, type Flow, type State } from '../review/review-state';
import { ReviewNote } from './ReviewNote';
import { useListFacts } from './ReviewQueue';
import { useReviewText } from './use-review-text';

type DetailFlow = Extract<Flow, { at: 'detail' }>;
type Props = Readonly<{ state: State; flow: DetailFlow; dispatch: Dispatch<Event> }>;

/** Position, kind of evidence and end of the paid period. No member and no payment reference. */
function EvidenceRows({ rows }: Pick<Evidence, 'rows'>) {
  const t = useTranslations('sponsors.memberImportReview.evidence');
  const text = useReviewText();
  const heading = 'h-auto py-2 [overflow-wrap:normal]';
  return (
    <details data-testid="import-review-evidence">
      <summary className="cursor-pointer py-2.5 font-semibold text-primary">{t('title')}</summary>
      {/* Words and dates stay whole; a table that is then too wide scrolls inside its card. */}
      <MemberImportTable
        caption={t('caption')}
        className="text-base [overflow-wrap:break-word] [&_td]:px-1 [&_th]:px-1"
      >
        <TableHeader>
          <TableRow>
            <TableHead className={heading}>{t('row')}</TableHead>
            <TableHead className={heading}>{t('kind')}</TableHead>
            <TableHead className={heading}>{t('paidThrough')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(row => (
            <TableRow key={row.position}>
              <TableHead scope="row" className="h-auto p-2 text-foreground">
                {text.number(row.position)}
              </TableHead>
              <TableCell>{text.kind(row.kind)}</TableCell>
              <TableCell className="whitespace-nowrap">{text.day(row.through)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </MemberImportTable>
    </details>
  );
}

function BackButton({ dispatch }: Pick<Props, 'dispatch'>) {
  const t = useTranslations('sponsors.memberImportReview');
  return (
    <Button
      type="button"
      variant="link"
      data-testid="import-review-back"
      onClick={() => dispatch({ type: 'leave', confirmed: false })}
    >
      {t('back')}
    </Button>
  );
}

/** One pending list with its evidence. A list that cannot be approved can still be returned. */
export function ReviewDetail({ state, flow, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  const facts = useListFacts();
  const { item, evidence, view, note } = flow;
  const { approval, capacity } = evidence;
  const ready = approval === 'ready';
  // While a choice is prepared this card stands behind the dialog.
  const disabled = !canSend(state);
  const blocked = ready ? null : (
    <p data-testid={`import-review-approval-${approval}`}>{t(`approval.${approval}`)}</p>
  );
  return (
    <ImportStatusCard
      testId="import-review-detail"
      tone={ready ? 'info' : 'warning'}
      tag={text.status('pending')}
      title={text.target(item.label)}
      text={
        (note || blocked) && (
          <>
            {note && <ReviewNote note={note} />}
            {blocked}
          </>
        )
      }
      actions={
        <>
          {ready && (
            <Button
              type="button"
              data-testid="import-review-approve"
              data-review-approve=""
              aria-haspopup="dialog"
              disabled={disabled}
              onClick={() => dispatch({ type: 'choose', choice: 'approved' })}
            >
              {t('approve')}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            data-testid="import-review-return"
            data-review-return=""
            aria-haspopup="dialog"
            disabled={disabled}
            onClick={() => dispatch({ type: 'choose', choice: 'rejected' })}
          >
            {t('return')}
          </Button>
          <BackButton dispatch={dispatch} />
        </>
      }
    >
      <Facts
        items={[
          ...facts(item),
          ...(capacity === null ? [] : [{ label: t('capacity'), value: text.number(capacity) }]),
        ]}
      />
      <EvidenceRows rows={evidence.rows} />
      {view && <p>{t('expires', { time: text.time(view.expiresAt) })}</p>}
    </ImportStatusCard>
  );
}

/** The evidence on the screen is too old for a decision. Nothing was sent. */
export function ExpiredDetail({ flow, dispatch }: Omit<Props, 'state'>) {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  return (
    <ImportStatusCard
      testId="import-review-expired"
      tone="warning"
      title={t('expired.title')}
      text={t('expired.text')}
      actions={
        <>
          <Button
            type="button"
            data-testid="import-review-reload"
            onClick={() => dispatch({ type: 'reload' })}
          >
            {t('expired.reload')}
          </Button>
          <BackButton dispatch={dispatch} />
        </>
      }
    >
      <p>{text.target(flow.item.label)}</p>
    </ImportStatusCard>
  );
}
