'use client';

import { Facts, ImportStatusCard } from '@/components/membership/member-import-card';
import { CANCEL_IMPORT_ASK, type ImportAct } from '@/components/membership/use-member-import-act';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { canSend, type Event, type Owed, type State } from '../review/review-state';
import { useReviewText } from './use-review-text';

type Props = Readonly<{ owed: Owed; dispatch: ImportAct<Event>; asking: boolean }>;

/** The original request as an answer of this epoch returned it. Without one there is nothing. */
function OriginalFacts({ shown }: Pick<Owed, 'shown'>) {
  const t = useTranslations('sponsors.memberImportReview');
  const shared = useTranslations('sponsors.memberImportStaff');
  const text = useReviewText();
  if (!shown) return null;
  const { decision, item } = shown;
  return (
    <Facts
      items={[
        { label: shared('history.target'), value: text.target(item.label) },
        { label: shared('history.rows'), value: text.number(item.rowCount) },
        { label: t('choice'), value: t(decision.choice === 'approved' ? 'approve' : 'return') },
        ...(decision.choice === 'rejected'
          ? [{ label: t('reason'), value: text.reason(decision.reason) }]
          : []),
      ]}
    />
  );
}

function CheckOutcome({
  dispatch,
  asking,
  variant,
}: Pick<Props, 'dispatch' | 'asking'> & Readonly<{ variant?: 'outline' }>) {
  const t = useTranslations('sponsors.memberImportReview.open');
  return (
    <Button
      type="button"
      variant={variant}
      data-testid="import-review-check-outcome"
      disabled={asking}
      onClick={() => dispatch({ type: 'outcome' })}
    >
      {t('checkOutcome')}
    </Button>
  );
}

/** A renewed request. It repeats exactly the decision that was sent and never says it was not. */
export function ReconfirmCard({
  state,
  owed,
  dispatch,
  asking,
}: Props & Readonly<{ state: State }>) {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  const { shown, proof, note } = owed;
  return (
    <ImportStatusCard
      testId="import-review-reconfirm"
      look="notice"
      tone="warning"
      title={t('reconfirm.title')}
      text={
        <>
          <p>{t('reconfirm.text')}</p>
          {note && <p data-testid={`import-review-note-${note}`}>{t(`note.${note}`)}</p>}
          {shown?.decision.choice === 'approved' && <p>{t('dialog.approveText')}</p>}
        </>
      }
      actions={
        <>
          <Button
            type="button"
            data-testid="import-review-confirm-again"
            disabled={asking || !canSend(state)}
            onClick={() => dispatch({ type: 'reconfirm' })}
          >
            {t('reconfirm.submit')}
          </Button>
          <CheckOutcome dispatch={dispatch} asking={asking} variant="outline" />
        </>
      }
    >
      <OriginalFacts shown={shown} />
      {proof && <p>{t('expires', { time: text.time(proof.expiresAt) })}</p>}
    </ImportStatusCard>
  );
}

/** A decision nobody has confirmed. The outcome comes first; renewal only after one check. */
export function OpenCard({ owed, dispatch, asking }: Props) {
  const t = useTranslations('sponsors.memberImportReview');
  const [leaving, setLeaving] = useState(false);
  const warningId = useId();
  const { shown, checked, note } = owed;
  const code = checked ? 'stillUnknown' : 'unknown';
  return (
    <ImportStatusCard
      testId={`import-review-${code}`}
      look="notice"
      tone="warning"
      title={t(`open.${code}.title`)}
      text={
        <>
          <p>{t(`open.${code}.text`)}</p>
          {note && <p data-testid={`import-review-note-${note}`}>{t(`note.${note}`)}</p>}
        </>
      }
      actions={
        <>
          <CheckOutcome dispatch={dispatch} asking={asking} />
          {checked && (
            <Button
              type="button"
              variant="outline"
              data-testid="import-review-renew"
              disabled={asking}
              onClick={() => dispatch({ type: 'renew' })}
            >
              {t('open.renew')}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            aria-expanded={leaving}
            data-testid="import-review-leave-open"
            onClick={() => {
              dispatch(CANCEL_IMPORT_ASK);
              setLeaving(shown => !shown);
            }}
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
                disabled={asking}
                onClick={({ currentTarget }) =>
                  dispatch(() =>
                    currentTarget.isConnected ? { type: 'leave', confirmed: true } : null
                  )
                }
              >
                {t('open.leave')}
              </Button>
            </>
          )}
        </>
      }
    >
      <OriginalFacts shown={shown} />
    </ImportStatusCard>
  );
}
