'use client';

import { ImportStatusCard } from '@/components/membership/member-import-card';
import { ImportRetryCard } from '@/components/membership/member-import-retry-card';
import { useMemberImportFocus } from '@/components/membership/use-member-import-focus';
import { useMemberImportOpening } from '@/components/membership/use-member-import-opening';
import { cn } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import {
  dialogOf,
  statusOf,
  viewOf,
  type FocusTarget,
  type Owed,
  type State,
} from '../review/review-state';
import { useReview } from '../review/use-review';
import { MemberImportDecisionDialog } from './MemberImportDecisionDialog';
import { MemberImportReviewHistory } from './MemberImportReviewHistory';
import { ReviewCard, WORK } from './ReviewCard';
import { useReviewText } from './use-review-text';

const FOCUS: Record<FocusTarget, string> = {
  card: '[data-card-heading]',
  retry: '[data-import-retry]',
  approve: '[data-review-approve]',
  return: '[data-review-return]',
};

/** While there are no lists to show. */
function useReadMessage({ scope, epochNo }: State): string {
  const t = useTranslations('sponsors.memberImportReview');
  if (scope.read === 'refused') return t('refused');
  // The first loading of the page needs no message; a return to it does.
  if (epochNo === 0) return '';
  return t(scope.read === 'failed' ? 'loadError' : 'refreshing');
}

function useOwedMessage(owed: Owed | null): string {
  const t = useTranslations('sponsors.memberImportReview');
  const note = owed?.note ? t(`note.${owed.note}`) : '';
  if (!owed || owed.proof) return note;
  // The state of an open decision comes first; the note says what just ended.
  const title = t(`open.${owed.checked ? 'stillUnknown' : 'unknown'}.title`);
  return note ? `${title}. ${note}` : title;
}

/** The one message of the live region. Results of the user's action are also read by the focus. */
function useAnnouncement(state: State): string {
  const t = useTranslations('sponsors.memberImportReview');
  const text = useReviewText();
  const { flow, request, scope, owed } = state;
  const read = useReadMessage(state);
  const open = useOwedMessage(owed);
  if (!scope.lists) return read;
  if (request) return t(WORK[request.kind]);
  if (owed) return open;
  if (viewOf(state) === 'expired') return `${t('expired.title')}. ${t('expired.text')}`;
  if (flow.at === 'done') {
    const status = text.status(statusOf(state, { listId: flow.listId, current: '' }));
    const title = t(`result.${flow.kind}`);
    return `${title}. ${status}`;
  }
  return flow.note ? t(`note.${flow.note}`) : '';
}

type Frame = Readonly<{
  expected: string;
  /** The head of the page. An open list is a record and brings its own. */
  head?: ReactNode;
  foot?: ReactNode;
}>;

/** One opening of the screen. */
function Opened({ head, foot, expected }: Frame): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportReview');
  const { state, act: dispatch, asking, notice, over, checkingDecision } = useReview(expected);
  const region = useRef<HTMLDivElement>(null);
  // The events of the dialog reach this region through React, although it is outside it in the DOM.
  const focus = useMemberImportFocus(region, state.focus, FOCUS);
  const announcement = useAnnouncement(state);
  const { epochNo, scope } = state;
  const dialog = dialogOf(state);
  const view = viewOf(state);
  const record = view === 'detail';
  const uncertain = scope.lists !== null && scope.read === 'failed';
  return (
    <div ref={region} {...focus} className="min-w-0">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {notice && !dialog ? t('loadError') : announcement}
      </p>
      <div
        className="space-y-8"
        data-testid={scope.lists ? 'member-import-review' : undefined}
        aria-busy={!scope.lists && scope.read === 'loading'}
      >
        <div>
          {!record && head}
          <div
            className={cn(
              'w-full min-w-0 space-y-4',
              !record && view !== 'queue' && 'max-w-[40rem]'
            )}
          >
            {notice && !dialog && (
              <ImportRetryCard
                testId="import-review-account-notice"
                title={t('loadError')}
                beside
              />
            )}
            {uncertain && (
              <ImportRetryCard
                testId="import-review-uncertain"
                title={t('loadError')}
                beside
                asking={asking}
                onRetry={() => dispatch({ type: 'retry' })}
              />
            )}
            {/* Another epoch is another card: nothing a component remembers comes with it. */}
            <ReviewCard
              key={epochNo}
              state={state}
              dispatch={dispatch}
              asking={asking}
              over={over}
            />
          </div>
        </div>
        {!record && <MemberImportReviewHistory state={state} dispatch={dispatch} asking={asking} />}
        {!record && foot}
      </div>
      {dialog && (
        <MemberImportDecisionDialog
          key={epochNo}
          view={dialog}
          dispatch={dispatch}
          asking={asking}
          notice={notice}
          checkingDecision={checkingDecision}
        />
      )}
    </div>
  );
}

/** Queue, evidence, one confirmed decision, its recovery and the history for one delegate. */
export function MemberImportReview({ head, foot, expected }: Frame): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportReview');
  const opening = useMemberImportOpening();
  if (opening !== null) return <Opened key={opening} head={head} foot={foot} expected={expected} />;
  return (
    <div aria-busy>
      {head}
      <div className="w-full min-w-0 max-w-[40rem]">
        <ImportStatusCard testId="import-review-loading" look="waiting" title={t('loading')} />
      </div>
    </div>
  );
}
