import type { Sealed } from '@/components/membership/member-import-sealed';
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
  /** The renewed proof of an open decision expired. */
  | 'renewalEnded'
  | 'sessionChanged';

export type Permit = Readonly<{ token: string; expiresAt: number }>;
/** What the open dialog holds. Nothing was sent. */
export type Draft = Readonly<{ choice: Choice; reason: Reason | null }>;
/** A decision that was sent and that nobody has confirmed. Its content is sealed. */
export type Open = Readonly<{
  target: Target;
  sent: Sealed<Original>;
  /** The last request that sent it. Its answer may come after a collapse. */
  write: number;
}>;
export type Attempt = Open &
  Readonly<{
    /** What the last `ready` answer of this epoch says about it. */
    shown: Readonly<{ item: ReviewItem; decision: Decision }> | null;
    /** Its outcome was checked in this epoch, after the last dispatch. Only then it is renewed. */
    checked: boolean;
  }>;
/** All that a collapse keeps: the list the person was at, and the open decision on it. */
export type Kept = Readonly<{ target: Target; open: Open | null }>;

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
   * An open decision. It ends with its own receipt, or with the terminal state of the list: then
   * nothing more can be sent, whoever decided.
   */
  | Readonly<{ at: 'attempt'; attempt: Attempt; proof: Permit | null; note: Note | null }>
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

export type ReviewRequest = Readonly<{ id: number }> &
  (
    | Readonly<{ kind: 'load'; target: Target; note: Note | null }>
    | Readonly<{ kind: 'prepare'; target: Target; decision: Decision; view: string }>
    | Readonly<{ kind: 'decide'; sent: Sealed<Original>; proof: string; first: boolean }>
    | Readonly<{ kind: 'outcome' | 'renew'; sent: Sealed<Original> }>
  );
export type ListRead = Readonly<{ id: number; pages: Pages; retried: boolean }>;
export type FocusTarget = 'card' | 'retry' | 'approve' | 'return';

export type State = Readonly<{
  /**
   * Rises with every collapse: after focus or resume, a page change, a definite refusal and another
   * viewer. Only answers to requests of this epoch are shown.
   */
  epochNo: number;
  /** The viewer tag. Only a list answer sets it, and `kept` belongs to it. */
  viewer: string | null;
  /** Set by a collapse, until the lists of the new epoch answer. */
  kept: Kept | null;
  scope: Readonly<{
    read: 'loading' | 'ready' | 'refreshing' | 'failed' | 'refused';
    pages: Pages;
    lists: ReviewLists | null;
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
  epochNo: 0,
  viewer: null,
  kept: null,
  scope: { read: 'loading', pages: FIRST, lists: null },
  statuses: new Map(),
  flow: queueFlow(),
  reading: { id: 1, pages: FIRST, retried: false },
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

/** Sends an open decision, for the first time or again. Its outcome is unknown from here on. */
export function sendDecision(
  state: State,
  { target, sent, shown }: Omit<Attempt, 'write' | 'checked'>,
  proof: string,
  first: boolean
): State {
  const next = send(state, { kind: 'decide', sent, proof, first });
  const attempt = { target, sent, shown, write: next.sequence, checked: false };
  return { ...next, flow: { at: 'attempt', attempt, proof: null, note: null } };
}

/** Starts the newest list read. Every earlier one stops counting. */
export function startRead(state: State, pages: Pages, retried = false): State {
  const id = state.sequence + 1;
  const read = state.scope.lists ? 'refreshing' : 'loading';
  const scope = { ...state.scope, read } as const;
  return { ...state, sequence: id, reading: { id, pages, retried }, scope };
}
export const pagesOf = (state: State): Pages => state.reading?.pages ?? state.scope.pages;

function keptOf({ kept, flow, request }: State): Kept | null {
  if (request?.kind === 'load') return { target: request.target, open: null };
  if (flow.at === 'detail') {
    const { entity, listId } = flow.item;
    return { target: { entity, listId }, open: null };
  }
  if (flow.at !== 'attempt') return kept;
  const { target, sent, write } = flow.attempt;
  return { target, open: { target, sent, write } };
}

/** The reason for the read that a second collapse interrupts, else nothing. */
function noteOf({ scope, flow, request }: State): Note | null {
  if (request?.kind === 'load') return request.note;
  return !scope.lists && flow.at === 'queue' ? flow.note : null;
}

/** Forgets all content, also what is in flight, and reads the lists again. */
export function collapse(
  state: State,
  {
    pages = pagesOf(state),
    note = noteOf(state),
    kept = keptOf(state),
  }: Partial<Readonly<{ pages: Pages; note: Note | null; kept: Kept | null }>> = {}
): State {
  const { epochNo, viewer, sequence, focus, sessions } = state;
  const scope = { ...initialState.scope, pages };
  const empty = { ...initialState, viewer, sequence, focus, sessions, scope };
  return startRead({ ...empty, epochNo: epochNo + 1, kept, flow: queueFlow(note) }, pages);
}

/** Another session: nothing is kept for it, and the shell is read again too. */
export const forgetSession = (state: State): State => ({
  ...focusOn(collapse(state, { pages: FIRST, note: 'sessionChanged', kept: null }), 'card'),
  viewer: null,
  sessions: state.sessions + 1,
});

export const isIdle = (state: State): boolean => state.request === null;
export const canSend = (state: State): boolean => isIdle(state) && state.scope.read === 'ready';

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
export function dialogOf({ flow, request }: State): DialogView | null {
  if (flow.at === 'detail' && flow.draft) {
    return { item: flow.item, draft: flow.draft, sending: request?.kind === 'prepare' };
  }
  if (request?.kind !== 'decide' || !request.first) return null;
  if (flow.at !== 'attempt' || !flow.attempt.shown) return null;
  const { item, decision } = flow.attempt.shown;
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
  if (request && request.kind !== 'prepare') return 'busy';
  switch (flow.at) {
    case 'detail':
      return flow.view ? 'detail' : 'expired';
    case 'attempt':
      return flow.proof ? 'reconfirm' : 'open';
    default:
      return flow.at;
  }
}
