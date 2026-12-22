import type { Statuses } from '@/components/membership/member-import-status';
import type { FocusRequest } from '@/components/membership/use-member-import-focus';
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

// State, events and derived views of the review screen. No React and no request here.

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
  | 'answerRefused'
  | 'openDropped'
  /** The renewed proof of an open decision expired or was not confirmed after a resume. */
  | 'renewalEnded'
  | 'resultCleared'
  | 'sessionChanged';

export type Permit = Readonly<{ token: string; expiresAt: number }>;
/** What the open dialog holds. Nothing was sent. */
export type Draft = Readonly<{ choice: Choice; reason: Reason | null }>;
export type Attempt = Original &
  Readonly<{
    item: ReviewItem;
    /** The outcome was checked at least once without a result, so renewal is offered. */
    asked: boolean;
  }>;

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
   * A decision that was sent and that nobody has confirmed. It ends with its own receipt, or with the
   * terminal state of the list: then nothing more can be sent, whoever decided.
   */
  | Readonly<{ at: 'attempt'; attempt: Attempt; proof: Permit | null; note: Note | null }>
  /** Holds no status and no reason: both are read from the last authorized list. */
  | Readonly<{ at: 'done'; kind: 'recorded'; item: ReviewItem; origin: Original }>
  | Readonly<{ at: 'done'; kind: 'decided'; item: ReviewItem }>;
export type Shown = Exclude<Flow, { at: 'queue' }>;

type LoadRequest = Readonly<{ kind: 'load'; target: Target; note: Note | null }>;
export type ReviewRequest = Readonly<{ id: number }> &
  (
    | LoadRequest
    | Readonly<{ kind: 'prepare'; target: Target; decision: Decision; view: string }>
    | Readonly<{
        kind: 'decide';
        original: Attempt;
        proof: string;
        first: boolean;
        /** A resume came before its answer, so that answer needs a newer scope to be shown. */
        carried?: true;
      }>
    | Readonly<{ kind: 'outcome' | 'renew'; original: Attempt }>
    /** Asks the server for a card that the fresh lists cannot confirm. */
    | Readonly<{ kind: 'verify'; shown: Shown }>
  );
export type ListRead = Readonly<{
  id: number;
  pages: Pages;
  retried: boolean;
  /** A resume stopped the opening of a list. It starts again if the fresh queue holds that list. */
  reopen: LoadRequest | null;
}>;
export type FocusTarget = 'card' | 'retry' | 'approve' | 'return';

export type State = Readonly<{
  /** The viewer tag. Only a list answer sets it. */
  epoch: string | null;
  scope: Readonly<{
    read: 'loading' | 'ready' | 'refreshing' | 'failed' | 'refused';
    pages: Pages;
    lists: ReviewLists | null;
    /** After focus or resume: nothing earlier is shown until a fresh answer confirms it. */
    concealed: boolean;
  }>;
  statuses: Statuses;
  flow: Flow;
  /** The one read and the one request whose answers count. The hook sends them. */
  reading: ListRead | null;
  request: ReviewRequest | null;
  sequence: number;
  /** Rises when the user's own action needs a new focus target. */
  focus: FocusRequest<FocusTarget>;
  /** Rises when the session changed, so the shell is read again too. */
  sessions: number;
}>;

export type Event =
  | Readonly<{ type: 'listed'; id: number; answer: ListAnswer }>
  | Readonly<{ type: 'answered'; id: number; answer: ReviewAnswer }>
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

export const initialState: State = {
  epoch: null,
  scope: { read: 'loading', pages: FIRST, lists: null, concealed: false },
  statuses: new Map(),
  flow: queueFlow(),
  reading: { id: 1, pages: FIRST, retried: false, reopen: null },
  request: null,
  sequence: 1,
  focus: { id: 0, to: 'card' },
  sessions: 0,
};

export const focusOn = (state: State, to: FocusTarget): State => ({
  ...state,
  focus: { id: state.focus.id + 1, to },
});

type Unsent<T> = T extends unknown ? Omit<T, 'id'> : never;
/** Makes this the one request whose answer counts. */
export function send(state: State, request: Unsent<ReviewRequest>): State {
  const id = state.sequence + 1;
  return { ...state, sequence: id, request: { ...request, id } };
}

/** Starts the newest list read. Every earlier one stops counting. */
export function startRead(
  state: State,
  pages: Pages,
  {
    conceal = false,
    retried = false,
    reopen = null,
  }: Partial<Pick<ListRead, 'retried' | 'reopen'> & Readonly<{ conceal: boolean }>> = {}
): State {
  const id = state.sequence + 1;
  const { lists, concealed } = state.scope;
  return {
    ...state,
    sequence: id,
    reading: { id, pages, retried, reopen },
    scope: {
      ...state.scope,
      read: lists ? 'refreshing' : 'loading',
      concealed: lists !== null && (concealed || conceal),
    },
  };
}
export const pagesOf = (state: State): Pages => state.reading?.pages ?? state.scope.pages;

/** Forgets everything of the earlier session: list, reason, attempt, result, pending answers. */
export const forgetSession = (state: State): State => ({
  ...focusOn(state, 'card'),
  epoch: null,
  statuses: new Map(),
  flow: queueFlow('sessionChanged'),
  request: null,
  scope: { read: 'loading', pages: FIRST, lists: null, concealed: false },
  sessions: state.sessions + 1,
});

export const isIdle = (state: State): boolean => state.request === null && !state.scope.concealed;
export const canSend = (state: State): boolean => isIdle(state) && state.scope.read === 'ready';

/** The card stays hidden until the fresh list, or its own check at the server, confirms it. */
export const isCardConcealed = (state: State): boolean =>
  state.scope.concealed || state.request?.kind === 'verify';

/** The current status of a shown list, whichever answer brought it. */
export const statusOf = (state: State, { listId, current }: ReviewItem): string =>
  state.statuses.get(listId) ?? current;

/** Lists still waiting. One that is known to be decided does not come back with a late page. */
export const queueOf = (state: State): readonly ReviewItem[] =>
  (state.scope.lists?.pending ?? []).filter(item => statusOf(state, item) === 'pending');

/** The actor's own receipt of a shown list. Only the lists bring it; its absence says nothing. */
export function ownOf(state: State, item: ReviewItem): ReviewItem['own'] {
  const listed = state.scope.lists?.history.find(({ listId }) => listId === item.listId);
  return (listed ?? item).own;
}

/** The dialog exists for an unsent choice and until its first dispatch is answered. */
export type DialogView = Readonly<{ item: ReviewItem; draft: Draft; sending: boolean }>;
export function dialogOf({ flow, request, scope }: State): DialogView | null {
  // The retry of a failed read is on the page, so the dialog steps back until it succeeds.
  if (scope.concealed && scope.read === 'failed') return null;
  if (flow.at === 'detail' && flow.draft) {
    return { item: flow.item, draft: flow.draft, sending: request?.kind === 'prepare' };
  }
  // Sent before a resume: its content is not confirmed again, and the card reports the progress.
  if (request?.kind !== 'decide' || !request.first || request.carried) return null;
  const { item, decision } = request.original;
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
  const { scope, request, flow } = state;
  if (!scope.lists) {
    if (scope.read === 'refused') return 'refused';
    return scope.read === 'failed' ? 'error' : 'loading';
  }
  if (!scope.lists.assigned) return 'noDelegation';
  // While a choice is prepared the dialog reports the progress and the list stays behind it.
  if (request && request.kind !== 'verify' && request.kind !== 'prepare') return 'busy';
  switch (flow.at) {
    case 'detail':
      return flow.view ? 'detail' : 'expired';
    case 'attempt':
      return flow.proof ? 'reconfirm' : 'open';
    default:
      return flow.at;
  }
}
