import { isDefinite } from '@/components/membership/member-import-answers';
import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ListAnswer } from './review-contract';
import {
  collapse,
  focusOn,
  forgetSession,
  queueFlow,
  send,
  type Kept,
  type Note,
  type State,
} from './review-state';

// What a list answer does to the screen: whose session it is, which statuses moved, and what the
// person returns to.

/** After a collapse the list is loaded by its id, or the open decision is shown without content. */
function reopen(state: State, { target, open }: Kept, note: Note | null): State {
  if (!open) return send(state, { kind: 'load', target, note });
  const attempt = { ...open, shown: null, checked: false };
  return { ...state, flow: { at: 'attempt', attempt, proof: null, note } };
}

function resolve(state: State, kept: Kept | null): State {
  const { flow, scope } = state;
  const open = kept ? kept.open !== null : flow.at === 'attempt';
  if (!scope.lists?.assigned) {
    return { ...state, flow: queueFlow(open ? 'openDropped' : null), request: null };
  }
  let listId = kept?.target.listId;
  if (flow.at === 'detail') listId = flow.item.listId;
  else if (flow.at === 'attempt') listId = flow.attempt.target.listId;
  // The terminal state ends it, whoever decided. The history itself says whether the receipt is own.
  const item = scope.lists.history.find(shown => shown.listId === listId);
  if (item)
    return {
      ...state,
      flow: { at: 'done', kind: 'decided', listId: item.listId, item },
      request: null,
    };
  return kept ? reopen(state, kept, flow.at === 'queue' ? flow.note : null) : state;
}

export function onListed(state: State, id: number, answer: ListAnswer): State {
  const { reading, kept } = state;
  if (reading?.id !== id) return state;
  const { pages, retried } = reading;

  if (answer.status === 'failed') {
    const refused = answer.code === 'refused';
    // A definite refusal also ends what is shown. Without any access only an open decision is kept,
    // sealed: the same session still has to ask for its outcome before anything is sent again.
    const left = isDefinite(answer.code) ? collapse(state) : state;
    const open = left.kept?.open ? left.kept : null;
    const failed: State = {
      ...left,
      kept: refused ? open : left.kept,
      reading: null,
      scope: { ...left.scope, read: refused ? 'refused' : 'failed' },
    };
    return retried ? focusOn(failed, 'retry') : failed;
  }

  const { lists, viewer } = answer;
  // The earlier session chose these pages; the new one reads its own first ones.
  if (state.viewer !== null && state.viewer !== viewer) return forgetSession(state);
  const listed: State = {
    ...state,
    viewer,
    kept: null,
    reading: null,
    // Last and later wins: a list on both pages has its decision.
    statuses: mergeStatuses(state.statuses, [...lists.pending, ...lists.history], 'history'),
    scope: { read: 'ready', pages, lists },
  };
  const next = resolve(listed, kept);
  return retried ? focusOn(next, 'card') : next;
}
