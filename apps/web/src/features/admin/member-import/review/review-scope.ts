import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ListAnswer, ReviewItem } from './review-contract';
import {
  FIRST,
  focusOn,
  forgetSession,
  queueFlow,
  send,
  startRead,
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
  return send(state, { kind: 'verify', shown });
}

function reconcile(state: State, fresh: Fresh, wasConcealed: boolean): State {
  const { flow } = state;
  if (flow.at === 'queue') return state;
  const shown = flow.at === 'attempt' ? flow.attempt.item : flow.item;
  const past = fresh.history.get(shown.listId);
  const item = past ?? fresh.pending.get(shown.listId);
  if (!item) return missing(state, flow, fresh, wasConcealed);

  switch (flow.at) {
    case 'detail': {
      const status = state.statuses.get(item.listId);
      if (status === 'pending') return { ...state, flow: { ...flow, item } };
      // Decided by a peer meanwhile. An unsent choice and its dialog end with it.
      return { ...state, flow: { at: 'done', kind: 'decided', item }, request: null };
    }
    case 'attempt': {
      if (!past) return state;
      if (past.own) {
        return { ...state, flow: { at: 'done', kind: 'decided', item: past }, request: null };
      }
      const attempt = { ...flow.attempt, item: past, decided: true };
      const request = state.request?.kind === 'renew' ? null : state.request;
      return { ...state, flow: { ...flow, attempt, proof: null }, request };
    }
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
  const unresolved = listed.flow.at === 'attempt';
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
        state.scope.concealed
      )
    : { ...listed, flow: queueFlow(unresolved ? 'openDropped' : null), request: null };
  return reading.retried ? focusOn(next, 'card') : next;
}
