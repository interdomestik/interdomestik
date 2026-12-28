import {
  rulesOf,
  standingOf,
  type Core,
  type Owed as OwedOf,
  type Permit,
} from '@/components/membership/member-import-rules';
import type {
  Choice,
  Decision,
  Evidence,
  ListAnswer,
  Original,
  Pages,
  Reason,
  ReviewAnswer,
  ReviewItem,
  ReviewLists,
  Target,
} from './review-contract';

// State, events and derived views of the review screen. No React and no request here. What both
// import screens share, and the two rules every answer passes, is in `member-import-rules`.

/** Why a card differs from what its state alone would say. */
export type Note =
  /** A decision was refused for certain, and the list was read again. */
  | 'refusedStale'
  | 'refusedConflict'
  | 'refusedUnavailable'
  /** The decision was not sent, or not accepted. */
  | 'notSent'
  | 'loadFailed'
  | 'listGone'
  /** The fresh history does not show the result that was on the screen. */
  | 'resultCleared'
  | 'answerRefused'
  /** The delegation ended while a decision waits for its outcome. */
  | 'openDropped'
  /** The renewed proof of an open decision expired, or a list answer came after it. */
  | 'renewalEnded'
  | 'sessionChanged';

export type { Permit };
/** What the open dialog holds. Nothing was sent. */
export type Draft = Readonly<{ choice: Choice; reason: Reason | null }>;

export type Flow =
  | Readonly<{ at: 'queue'; note: Note | null }>
  | Readonly<{
      at: 'detail';
      item: ReviewItem;
      evidence: Evidence;
      /** Null once expired: the evidence must be read again before a decision. */
      view: Permit | null;
      draft: Draft | null;
      note: Note | null;
    }>
  /**
   * Holds no status and no reason: both are read from the last authorized list. `item` is null after a
   * receipt for a decision whose content is not known in this epoch; then the lists bring it.
   */
  | Readonly<{
      at: 'done';
      kind: 'recorded' | 'decided';
      listId: string;
      item: ReviewItem | null;
    }>;

type Parts = Readonly<{
  pages: Pages;
  lists: ReviewLists;
  answer: ReviewAnswer;
  flow: Flow;
  request:
    | Readonly<{ kind: 'load'; target: Target; note: Note | null }>
    | Readonly<{ kind: 'prepare'; target: Target; decision: Decision; view: string }>;
  /** The list the person was at. */
  own: Target;
  original: Original;
  about: Target;
  shown: Readonly<{ item: ReviewItem; decision: Decision }>;
  why: never;
  first: Target;
  note: Note;
  focus: 'approve' | 'return';
}>;
/**
 * A decision that was sent and that nobody has confirmed. It ends with its own receipt, or with the
 * terminal state of the list: then nothing more can be sent, whoever decided.
 */
export type Owed = OwedOf<Parts>;
export type State = Core<Parts>;
export type ReviewRequest = NonNullable<State['request']>;
export type FocusTarget = State['focus']['to'];

export type Event =
  | Readonly<{ type: 'listed'; id: number; answer: ListAnswer }>
  | Readonly<{ type: 'answered'; id: number; answer: ReviewAnswer }>
  | Readonly<{ type: 'interrupted'; id: number; unsent: boolean }>
  | Readonly<{ type: 'resume' | 'retry' }>
  | Readonly<{ type: 'page'; pages: Partial<Pages> }>
  | Readonly<{ type: 'open'; listId: string }>
  | Readonly<{ type: 'choose'; choice: Choice }>
  | Readonly<{ type: 'reason'; reason: Reason }>
  | Readonly<{ type: 'dismiss' | 'confirm' | 'reload' | 'outcome' | 'renew' | 'reconfirm' }>
  | Readonly<{ type: 'leave'; confirmed: boolean }>
  | Readonly<{ type: 'expired'; token: string }>;

export const FIRST: Pages = { pendingPage: 1, historyPage: 1 };
export const queueFlow = (note: Note | null = null): Flow => ({ at: 'queue', note });

/** A collapse keeps the list the person was at, and the reason for a read that it interrupts. */
function keep({ kept, flow, request, scope }: State) {
  if (request?.kind === 'load') return { own: request.target, note: request.note };
  if (flow.at === 'detail') {
    const { entity, listId } = flow.item;
    return { own: { entity, listId }, note: null };
  }
  return { own: kept, note: !scope.lists && flow.at === 'queue' ? flow.note : null };
}

export const rules = rulesOf<Parts>({
  first: FIRST,
  blank: queueFlow,
  notes: {
    sessionChanged: 'sessionChanged',
    answerRefused: 'answerRefused',
    openDropped: 'openDropped',
    renewalEnded: 'renewalEnded',
    resultCleared: 'resultCleared',
  },
  keep,
});
export const { focusOn, pagesOf, isIdle, canSend, startRead, send, write, collapse } = rules;
export const initialState = rules.initial;

/** The current status of a shown list, whichever answer brought it. */
export const statusOf = (
  state: State,
  { listId, current }: Pick<ReviewItem, 'listId' | 'current'>
): string => state.statuses.get(listId) ?? current;

/** Lists still waiting. One that is known to be decided does not come back with a late page. */
export const queueOf = (state: State): readonly ReviewItem[] =>
  (state.scope.lists?.pending ?? []).filter(item => statusOf(state, item) === 'pending');

/** The facts of a decided list. The fresh history comes first: only it holds the own receipt. */
export const resultOf = (
  state: State,
  { listId, item }: Extract<Flow, { at: 'done' }>
): ReviewItem | null => state.scope.lists?.history.find(listed => listed.listId === listId) ?? item;

/** The dialog exists for an unsent choice and until its first dispatch is answered. */
export type DialogView = Readonly<{ item: ReviewItem; draft: Draft; sending: boolean }>;
export function dialogOf({ flow, request, owed }: State): DialogView | null {
  if (flow.at === 'detail' && flow.draft) {
    return { item: flow.item, draft: flow.draft, sending: request?.kind === 'prepare' };
  }
  if (request?.kind !== 'write' || request.first === null || !owed?.shown) return null;
  const { item, decision } = owed.shown;
  const reason = decision.choice === 'rejected' ? decision.reason : null;
  return { item, draft: { choice: decision.choice, reason }, sending: true };
}

export type View =
  | 'loading'
  | 'error'
  | 'refused'
  | 'noDelegation'
  | 'busy'
  | 'queue'
  | 'detail'
  | 'expired'
  | 'reconfirm'
  | 'open'
  | 'done';

/** What the card shows. Copy follows this view, never the last answer alone. */
export function viewOf(state: State): View {
  const standing = standingOf(state);
  if (standing) return standing;
  const { scope, request, flow } = state;
  if (!scope.lists?.assigned) return 'noDelegation';
  // While a choice is prepared the dialog reports the progress and the list stays behind it.
  if (request && request.kind !== 'prepare') return 'busy';
  if (flow.at === 'detail') return flow.view ? 'detail' : 'expired';
  return flow.at;
}
