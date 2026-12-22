'use client';

import { Facts, ImportStatusCard } from '@/components/membership/member-import-card';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useState, type Dispatch } from 'react';
import { canSend, type Attempt, type Event, type Flow, type State } from '../review/review-state';
import { ReviewNote } from './ReviewNote';
import { useReviewText } from './use-review-text';

type AttemptFlow = Extract<Flow, { at: 'attempt' }>;
type Props = Readonly<{ flow: AttemptFlow; dispatch: Dispatch<Event> }>;

/** The original request, read-only. Once another decision may exist, the reason is not shown. */
function OriginalFacts({ attempt }: Readonly<{ attempt: Attempt }>) {
  const t = useTranslations('sponsors.memberImportReview');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  const { decision, item, decided } = attempt;
  return (
    <Facts
      items={[
        { label: shared('history.target'), value: text.target(item.label) },
        { label: shared('history.rows'), value: text.number(item.rowCount) },
        { label: t('choice'), value: t(decision.choice === 'approved' ? 'approve' : 'return') },
        ...(decision.choice === 'rejected' && !decided
          ? [{ label: t('reason'), value: text.reason(decision.reason) }]
          : []),
      ]}
    />
  );
}

function CheckOutcome({
  dispatch,
  variant,
}: Pick<Props, 'dispatch'> & Readonly<{ variant?: 'outline' }>) {
  const t = useTranslations('sponsors.memberImportReview.open');
  return (
    <Button
      type="button"
      variant={variant}
      data-testid="import-review-check-outcome"
      onClick={() => dispatch({ type: 'outcome' })}
    >
      {t('checkOutcome')}
    </Button>
  );
}

/** A renewed request. It repeats exactly the decision that was sent and never says it was not. */
export function ReconfirmCard({ state, flow, dispatch }: Props & Readonly<{ state: State }>) {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  const { attempt, proof, note } = flow;
  return (
    <ImportStatusCard
      testId="import-review-reconfirm"
      tone="warning"
      title={t('reconfirm.title')}
      text={
        <>
          <p>{t('reconfirm.text')}</p>
          {note && <ReviewNote note={note} />}
          {attempt.decision.choice === 'approved' && <p>{t('dialog.approveText')}</p>}
        </>
      }
      actions={
        <>
          <Button
            type="button"
            data-testid="import-review-confirm-again"
            disabled={!canSend(state)}
            onClick={() => dispatch({ type: 'reconfirm' })}
          >
            {t('reconfirm.submit')}
          </Button>
          <CheckOutcome dispatch={dispatch} variant="outline" />
        </>
      }
    >
      <OriginalFacts attempt={attempt} />
      {proof && <p>{t('expires', { time: text.time(proof.expiresAt) })}</p>}
    </ImportStatusCard>
  );
}

/** A decision nobody has confirmed. The outcome comes first; renewal only after one check. */
export function OpenCard({ flow, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportReview');
  const [leaving, setLeaving] = useState(false);
  const warningId = useId();
  const { attempt, note } = flow;
  const code = attempt.asked ? 'stillUnknown' : 'unknown';
  return (
    <ImportStatusCard
      testId={`import-review-${code}`}
      tone="warning"
      title={t(`open.${code}.title`)}
      text={
        <>
          <p>{attempt.decided ? t('open.decided') : t(`open.${code}.text`)}</p>
          {note && <ReviewNote note={note} />}
        </>
      }
      actions={
        <>
          <CheckOutcome dispatch={dispatch} />
          {attempt.asked && !attempt.decided && (
            <Button
              type="button"
              variant="outline"
              data-testid="import-review-renew"
              onClick={() => dispatch({ type: 'renew' })}
            >
              {t('open.renew')}
            </Button>
          )}
          <Button
            type="button"
            variant="link"
            aria-expanded={leaving}
            data-testid="import-review-leave-open"
            onClick={() => setLeaving(shown => !shown)}
          >
            {t('backOpen')}
          </Button>
          {leaving && (
            <>
              <p id={warningId}>{t('open.leaveText')}</p>
              <Button
                type="button"
                variant="outline"
                aria-describedby={warningId}
                data-testid="import-review-leave"
                onClick={() => dispatch({ type: 'leave', confirmed: true })}
              >
                {t('open.leave')}
              </Button>
            </>
          )}
        </>
      }
    >
      <OriginalFacts attempt={attempt} />
    </ImportStatusCard>
  );
}
