'use client';

import { useMemberImportFocus } from '@/components/membership/use-member-import-focus';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import {
  dialogOf,
  isCardConcealed,
  statusOf,
  viewOf,
  type FocusTarget,
  type State,
} from '../review/review-state';
import { useReview } from '../review/use-review';
import { MemberImportDecisionDialog } from './MemberImportDecisionDialog';
import { MemberImportReviewHistory } from './MemberImportReviewHistory';
import { RetryCard, ReviewCard, WORK } from './ReviewCard';
import { useReviewText } from './use-review-text';

const FOCUS: Record<FocusTarget, string> = {
  card: '[data-card-heading]',
  retry: '[data-import-retry]',
  approve: '[data-review-approve]',
  return: '[data-review-return]',
};

/** The one message of the live region. Results of the user's action are also read by the focus. */
function useAnnouncement(state: State): string {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  const { flow, request, scope } = state;
  if (isCardConcealed(state)) return t(scope.read === 'failed' ? 'loadError' : 'refreshing');
  if (!scope.lists) return scope.read === 'refused' ? t('refused') : '';
  if (request && request.kind !== 'verify') return t(WORK[request.kind]);
  if (viewOf(state) === 'expired') return `${t('expired.title')}. ${t('expired.text')}`;
  if (flow.at === 'done') {
    return `${t(`result.${flow.kind}`)}. ${text.status(statusOf(state, flow.item))}`;
  }
  const note = flow.note ? t(`note.${flow.note}`) : '';
  if (flow.at !== 'attempt' || flow.proof) return note;
  // The state of an open decision comes first; the note says what just ended.
  const title = t(`open.${flow.attempt.asked ? 'stillUnknown' : 'unknown'}.title`);
  return note ? `${title}. ${note}` : title;
}

// `visibility` keeps the layout and hides the content from sight, keyboard and screen readers.
const HIDDEN = { visibility: 'hidden' } as const;

/** Queue, evidence, one confirmed decision, its recovery and the history for one delegate. */
export function MemberImportReview(): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportReview');
  const [state, dispatch] = useReview();
  const region = useRef<HTMLDivElement>(null);
  const concealed = isCardConcealed(state);
  // The events of the dialog reach this region through React, although it is outside it in the DOM.
  const focus = useMemberImportFocus(region, state.focus, FOCUS, concealed);
  const announcement = useAnnouncement(state);
  const { scope } = state;
  const dialog = dialogOf(state);
  const uncertain = scope.lists !== null && scope.read === 'failed';
  return (
    <div ref={region} {...focus} className="min-w-0">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <div
        className="space-y-8"
        data-testid={scope.lists ? 'member-import-review' : undefined}
        aria-busy={concealed && !uncertain}
      >
        <div className="relative mx-auto w-full min-w-0 max-w-[40rem] space-y-4">
          {uncertain && (
            <RetryCard
              testId="import-review-uncertain"
              title={t('loadError')}
              dispatch={dispatch}
            />
          )}
          {concealed && !uncertain && (
            <p aria-hidden="true" className="absolute inset-x-0 top-6 text-center">
              {t('refreshing')}
            </p>
          )}
          <div style={concealed ? HIDDEN : undefined}>
            <ReviewCard state={state} dispatch={dispatch} />
          </div>
        </div>
        <div style={scope.concealed ? HIDDEN : undefined}>
          <MemberImportReviewHistory state={state} dispatch={dispatch} />
        </div>
      </div>
      {dialog && (
        <MemberImportDecisionDialog view={dialog} concealed={concealed} dispatch={dispatch} />
      )}
    </div>
  );
}
