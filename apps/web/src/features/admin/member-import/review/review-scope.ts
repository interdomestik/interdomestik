import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ListAnswer, ReviewItem } from './review-contract';
import {
  FIRST,
  focusOn,
  forgetSession,
  queueFlow,
  send,
  startRead,
  type Flow,
  type ListRead,
  type Note,
  type Shown,
  type State,
} from './review-state';

// What a list answer does to the screen: whose session it is, which statuses moved, and which part
// of the current card it still confirms.

type Fresh = Readonly<{
  pending: ReadonlyMap<string, ReviewItem>;
  history: ReadonlyMap<string, ReviewItem>;
  /** Everything the actor may review is on these pages, so a missing list is gone. */
  complete: boolean;
}>;

const byId = (items: readonly ReviewItem[]) => new Map(items.map(item => [item.listId, item]));
const drop = (state: State, note: Note): State => ({
  ...state,
  flow: queueFlow(note),
  request: null,
});

/** A shown list that is on neither page. */
function missing(state: State, shown: Shown, fresh: Fresh, wasConcealed: boolean): State {
  if (fresh.complete) {
    const notes = { detail: 'listGone', attempt: 'openDropped', done: 'resultCleared' } as const;
    return drop(state, notes[shown.at]);
  }
  // The answer to a request in flight will confirm it, or not.
  if (!wasConcealed || state.request) return state;
  return shown.at === 'attempt' ? unresolved(state, shown) : send(state, { kind: 'verify', shown });
}

/** The queue, with a list that was being opened when the scope was read again. */
function reopened(state: State, fresh: Fresh, reopen: ListRead['reopen']): State {
  const load = reopen ?? (state.request?.kind === 'load' ? state.request : null);
  if (!load) return state;
  const decided = fresh.history.has(load.target.listId);
  const waiting = fresh.pending.has(load.target.listId) && !decided;
  if (reopen && waiting) return send(state, reopen);
  if (!reopen && !fresh.complete) return state;
  return waiting
    ? state
    : drop(state, load.note ?? (fresh.complete || decided ? 'listGone' : 'loadFailed'));
}

/**
 * A decision nobody has confirmed. Wherever its list is shown now, after a concealment its outcome is
 * checked first; an earlier renewal is not used any more.
 */
function unresolved(state: State, flow: Extract<Flow, { at: 'attempt' }>): State {
  const note = flow.proof ? 'renewalEnded' : flow.note;
  const open = { ...flow, proof: null, note };
  return send({ ...state, flow: open }, { kind: 'verify', shown: open });
}

function reconcile(
  state: State,
  fresh: Fresh,
  wasConcealed: boolean,
  reopen: ListRead['reopen']
): State {
  const { flow } = state;
  if (flow.at === 'queue') return reopened(state, fresh, reopen);
  const shown = flow.at === 'attempt' ? flow.attempt.item : flow.item;
  const past = fresh.history.get(shown.listId);
  const item = past ?? fresh.pending.get(shown.listId);
  if (!item) return missing(state, flow, fresh, wasConcealed);

  switch (flow.at) {
    case 'detail': {
      const status = state.statuses.get(item.listId);
      if (status === 'pending') return { ...state, flow: { ...flow, item } };
      // Decided meanwhile. An unsent choice and its dialog end with it.
      return { ...state, flow: { at: 'done', kind: 'decided', item }, request: null };
    }
    case 'attempt':
      // The terminal state ends the attempt. The history itself says whether the receipt is own.
      if (past) {
        return { ...state, flow: { at: 'done', kind: 'decided', item: past }, request: null };
      }
      return wasConcealed && !state.request ? unresolved(state, flow) : state;
    case 'done':
      // The receipt is the actor's under the recorded, still current delegation, or not shown.
      if (flow.kind === 'recorded' && past && !past.own) return drop(state, 'resultCleared');
      return { ...state, flow: { ...flow, item } };
  }
}

export function onListed(state: State, id: number, answer: ListAnswer): State {
  const { reading } = state;
  if (reading?.id !== id) return state;
  const answered: State = { ...state, reading: null };

  if (answer.status === 'failed') {
    if (answer.code !== 'refused') {
      const failed: State = { ...answered, scope: { ...state.scope, read: 'failed' } };
      return reading.retried ? focusOn(failed, 'retry') : failed;
    }
    const refused: State = {
      ...answered,
      epoch: null,
      statuses: new Map(),
      flow: queueFlow(),
      request: null,
      scope: { read: 'refused', pages: FIRST, lists: null, concealed: false },
    };
    return reading.retried ? focusOn(refused, 'retry') : refused;
  }

  const { lists, viewer } = answer;
  const { pages } = reading;
  const changed = state.epoch !== null && state.epoch !== viewer;
  const own = changed ? forgetSession(answered) : answered;
  // The earlier session chose these pages; the new one starts at its own first ones.
  if (changed && (pages.pendingPage > 1 || pages.historyPage > 1)) return startRead(own, FIRST);

  const listed: State = {
    ...own,
    epoch: viewer,
    // Last and later wins: a list on both pages has its decision.
    statuses: mergeStatuses(own.statuses, [...lists.pending, ...lists.history], 'history'),
    scope: { read: 'ready', pages, lists, concealed: false },
  };
  const open = listed.flow.at === 'attempt';
  const next = lists.assigned
    ? reconcile(
        listed,
        {
          pending: byId(lists.pending),
          history: byId(lists.history),
          complete:
            pages.pendingPage === 1 &&
            pages.historyPage === 1 &&
            !lists.morePending &&
            !lists.moreHistory,
        },
        state.scope.concealed,
        reading.reopen
      )
    : { ...listed, flow: queueFlow(open ? 'openDropped' : null), request: null };
  return reading.retried ? focusOn(next, 'card') : next;
}
