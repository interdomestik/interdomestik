'use client';

import { Facts, ImportNotice, ImportStatusCard } from '@/components/membership/member-import-card';
import { MemberImportDetails } from '@/components/membership/member-import-details';
import { MemberImportRows } from '@/components/membership/member-import-rows';
import { Button, Status } from '@interdomestik/ui';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, type Dispatch } from 'react';
import type { Evidence } from '../review/review-contract';
import { canSend, type Event, type Flow, type State } from '../review/review-state';
import { ReviewNote } from './ReviewNote';
import { useListFacts } from './ReviewQueue';
import { useReviewText } from './use-review-text';

type DetailFlow = Extract<Flow, { at: 'detail' }>;
type Props = Readonly<{ state: State; flow: DetailFlow; dispatch: Dispatch<Event> }>;
type RecordHeadProps = Readonly<{
  title: string;
  titleId: string;
  status: string;
  dispatch: Dispatch<Event>;
}>;

/** Position, kind of evidence and end of the paid period. No member and no payment reference. */
function EvidenceRows({ rows }: Pick<Evidence, 'rows'>) {
  const t = useTranslations('sponsors.memberImportReview.evidence');
  const text = useReviewText();
  return (
    <MemberImportDetails title={t('title')} testId="import-review-evidence">
      {/* Words and dates stay whole; a table that is then too wide scrolls inside its card. */}
      <MemberImportRows
        caption={t('caption')}
        tableClassName="[overflow-wrap:break-word]"
        columns={[{ label: t('row') }, { label: t('kind') }, { label: t('paidThrough') }]}
        rows={rows.map(row => ({
          key: String(row.position),
          title: `${t('row')} ${text.number(row.position)}`,
          cells: [
            text.number(row.position),
            text.kind(row.kind),
            <span key="through" className="whitespace-nowrap">
              {text.day(row.through)}
            </span>,
          ],
        }))}
      />
    </MemberImportDetails>
  );
}

/** The head of the record. The way back leads to the lists, with the page they were on. */
function RecordHead({ title, titleId, status, dispatch }: RecordHeadProps) {
  const t = useTranslations('sponsors.memberImportReview');
  return (
    <header data-slot="page-head">
      <button
        type="button"
        data-slot="page-head-back"
        data-testid="import-review-back"
        onClick={() => dispatch({ type: 'leave', confirmed: false })}
      >
        <ArrowLeft aria-hidden="true" />
        {t('queue.title')}
      </button>
      <div data-slot="page-head-title">
        <h1
          id={titleId}
          data-card-heading=""
          tabIndex={-1}
          className="rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
        >
          {title}
        </h1>
        <Status tone="turn">{status}</Status>
      </div>
    </header>
  );
}

/** One pending list with its evidence. A list that cannot be approved can still be returned. */
export function ReviewDetail({ state, flow, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  const facts = useListFacts();
  const titleId = useId();
  const { item, evidence, view, note } = flow;
  const { approval, capacity } = evidence;
  const ready = approval === 'ready';
  // While a choice is prepared this card stands behind the dialog.
  const disabled = !canSend(state);
  return (
    <section data-testid="import-review-detail" aria-labelledby={titleId} className="min-w-0">
      <RecordHead
        title={text.target(item.label)}
        titleId={titleId}
        status={text.status('pending')}
        dispatch={dispatch}
      />
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-5 min-[900px]:gap-7">
        <div
          data-slot="card"
          className="border bg-card p-5 [overflow-wrap:anywhere] min-[900px]:p-6"
        >
          <Facts
            items={[
              ...facts(item),
              ...(capacity === null
                ? []
                : [{ label: t('capacity'), value: text.number(capacity) }]),
            ]}
          />
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
          <div data-slot="card" className="border bg-card px-5 py-2 min-[900px]:px-6">
            <EvidenceRows rows={evidence.rows} />
          </div>
          <div className="grid gap-4 rounded-[var(--radius-panel)] bg-[hsl(var(--primary-soft))] p-5 min-[900px]:p-6">
            {note && <ReviewNote note={note} />}
            {!ready && (
              <ImportNotice testId={`import-review-approval-${approval}`}>
                <p>{t(`approval.${approval}`)}</p>
              </ImportNotice>
            )}
            {view && <p>{t('expires', { time: text.time(view.expiresAt) })}</p>}
            <div className="flex flex-wrap gap-3">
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
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The evidence on the screen is too old for a decision. Nothing was sent. */
export function ExpiredDetail({
  flow,
  dispatch,
  asking,
}: Omit<Props, 'state'> & Readonly<{ asking: boolean }>) {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  return (
    <ImportStatusCard
      testId="import-review-expired"
      look="notice"
      tone="warning"
      title={t('expired.title')}
      text={t('expired.text')}
      actions={
        <>
          <Button
            type="button"
            data-testid="import-review-reload"
            disabled={asking}
            onClick={() => dispatch({ type: 'reload' })}
          >
            {t('expired.reload')}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="import-review-back"
            onClick={() => dispatch({ type: 'leave', confirmed: false })}
          >
            {t('back')}
          </Button>
        </>
      }
    >
      <p>{text.target(flow.item.label)}</p>
    </ImportStatusCard>
  );
}
