import { onAnswered } from './review-answers';
import type { Choice, Decision } from './review-contract';
import { onListed } from './review-scope';
import {
  canSend,
  FIRST,
  focusOn,
  isIdle,
  pagesOf,
  queueFlow,
  queueOf,
  send,
  startRead,
  type Draft,
  type Event,
  type State,
} from './review-state';

// The user's own actions. An action the current state does not allow changes nothing, so a stale
// control or a second click cannot start anything.

function open(state: State, listId: string): State {
  const item = queueOf(state).find(shown => shown.listId === listId);
  if (!item || state.flow.at !== 'queue' || !canSend(state)) return state;
  const target = { entity: item.entity, listId };
  return send(focusOn({ ...state, flow: queueFlow() }, 'card'), {
    kind: 'load',
    target,
    note: null,
  });
}

function choose(state: State, choice: Choice): State {
  const { flow } = state;
  if (flow.at !== 'detail' || !flow.view || !canSend(state)) return state;
  if (choice === 'approved' && flow.evidence.approval !== 'ready') return state;
  return { ...state, flow: { ...flow, draft: { choice, reason: null }, note: null } };
}

function decisionOf({ choice, reason }: Draft): Decision | null {
  if (choice === 'approved') return { choice };
  return reason && { choice, reason };
}

function confirm(state: State): State {
  const { flow } = state;
  if (flow.at !== 'detail' || !flow.view || !flow.draft || !canSend(state)) return state;
  const decision = decisionOf(flow.draft);
  if (!decision) return state;
  const { entity, listId } = flow.item;
  const target = { entity, listId };
  return send(state, { kind: 'prepare', target, decision, view: flow.view.token });
}

/** The same request once more, with a renewed proof and a new confirmation. */
function reconfirm(state: State): State {
  const { flow } = state;
  if (flow.at !== 'attempt' || !flow.proof || !canSend(state)) return state;
  const { attempt, proof } = flow;
  const sent: State = { ...state, flow: { ...flow, proof: null, note: null } };
  const request = { kind: 'decide', original: attempt, proof: proof.token, first: false } as const;
  return send(focusOn(sent, 'card'), request);
}

function leave(state: State, confirmed: boolean): State {
  const { flow } = state;
  if (flow.at === 'queue' || !isIdle(state)) return state;
  const unresolved = flow.at === 'attempt';
  if (unresolved && !confirmed) return state;
  const left = focusOn({ ...state, flow: queueFlow() }, 'card');
  // If the abandoned decision was recorded after all, the first page shows it.
  return unresolved ? startRead(left, FIRST) : left;
}

function expire(state: State, token: string): State {
  const { flow, request } = state;
  if (flow.at === 'detail' && flow.view?.token === token) {
    // An open confirmation ends with the evidence it was made for, unless it was already given.
    const draft = request?.kind === 'prepare' ? flow.draft : null;
    return { ...state, flow: { ...flow, view: null, draft } };
  }
  if (flow.at !== 'attempt' || flow.proof?.token !== token) return state;
  return { ...state, flow: { ...flow, proof: null, note: 'renewalEnded' } };
}

/**
 * Only a dispatched decision is still waited for, because it may have written. Every other request
 * started under a scope that is read again now, so its answer no longer counts.
 */
function resume(state: State): State {
  const { flow, request, reading } = state;
  const reopen =
    request?.kind === 'load'
      ? ({ kind: 'load', target: request.target, note: request.note } as const)
      : (reading?.reopen ?? null);
  const kept = request?.kind === 'decide' ? { ...request, carried: true as const } : null;
  // The dialog outlived its view only for the preparation that ends here.
  const next = flow.at === 'detail' && !flow.view ? { ...flow, draft: null } : flow;
  return startRead({ ...state, flow: next, request: kept }, pagesOf(state), {
    conceal: true,
    reopen,
  });
}

export function reduce(state: State, event: Event): State {
  const { flow, request } = state;
  switch (event.type) {
    case 'listed':
      return onListed(state, event.id, event.answer);
    case 'answered':
      return onAnswered(state, event.id, event.answer);
    case 'resume':
      return resume(state);
    case 'retry':
      return startRead(state, state.scope.pages, { retried: true });
    case 'page':
      return state.scope.concealed
        ? state
        : startRead(state, { ...pagesOf(state), ...event.pages });
    case 'open':
      return open(state, event.listId);
    case 'choose':
      return choose(state, event.choice);
    case 'reason':
      return flow.at === 'detail' && flow.draft?.choice === 'rejected' && request === null
        ? { ...state, flow: { ...flow, draft: { ...flow.draft, reason: event.reason } } }
        : state;
    case 'dismiss': {
      if (flow.at !== 'detail' || !flow.draft || request !== null) return state;
      const opener = flow.draft.choice === 'approved' ? 'approve' : 'return';
      return focusOn({ ...state, flow: { ...flow, draft: null } }, opener);
    }
    case 'confirm':
      return confirm(state);
    case 'reload': {
      if (flow.at !== 'detail' || flow.view || !canSend(state)) return state;
      const { entity, listId } = flow.item;
      const next = focusOn({ ...state, flow: queueFlow() }, 'card');
      return send(next, { kind: 'load', target: { entity, listId }, note: null });
    }
    case 'outcome':
      return flow.at === 'attempt' && isIdle(state)
        ? send(focusOn(state, 'card'), { kind: 'outcome', original: flow.attempt })
        : state;
    case 'renew':
      return flow.at === 'attempt' && !flow.proof && flow.attempt.asked && isIdle(state)
        ? send(focusOn(state, 'card'), { kind: 'renew', original: flow.attempt })
        : state;
    case 'reconfirm':
      return reconfirm(state);
    case 'leave':
      return leave(state, event.confirmed);
    case 'expired':
      return expire(state, event.token);
  }
}
