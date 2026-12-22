import { isDefinite, type FailureCode } from '@/components/membership/member-import-answers';
import { seal } from '@/components/membership/member-import-sealed';
import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ReviewAnswer, ReviewItem, Target } from './review-contract';
import {
  canSend,
  collapse,
  FIRST,
  focusOn,
  forgetSession,
  queueFlow,
  send,
  sendDecision,
  startRead,
  statusOf,
  type Attempt,
  type Flow,
  type Note,
  type ReviewRequest,
  type State,
} from './review-state';

// What the answer to the current request does. A decision that was sent stays open until its
// receipt or the terminal state of the list is found; no refusal, expiry or new proof settles it.

type RequestOf<Kind extends ReviewRequest['kind']> = Extract<ReviewRequest, { kind: Kind }>;
type AttemptFlow = Extract<Flow, { at: 'attempt' }>;

/** A decision on the list exists. Its page shows it too, so the lists are read again. */
const done = (state: State, flow: Omit<Extract<Flow, { at: 'done' }>, 'at'>): State =>
  startRead({ ...state, flow: { at: 'done', ...flow } }, FIRST);
const decided = (state: State, item: ReviewItem): State =>
  done(state, { kind: 'decided', listId: item.listId, item });

function afterLoad(state: State, { note }: RequestOf<'load'>, answer: ReviewAnswer): State {
  if (answer.status === 'decided') return decided(state, answer.item);
  if (answer.status !== 'pending') {
    if (answer.status !== 'failed' || !isDefinite(answer.code)) {
      return { ...state, flow: queueFlow(note ?? 'loadFailed') };
    }
    // Nothing is kept, so a list that cannot be loaded is not asked for again by itself.
    const gone = answer.code === 'refused' ? 'listGone' : 'loadFailed';
    return collapse(state, { note: note ?? gone, kept: null });
  }
  const { item, evidence, view: token, expiresAt } = answer;
  // A newer answer already brought its decision; this one is older.
  if (statusOf(state, item) !== 'pending') {
    return startRead({ ...state, flow: queueFlow() }, FIRST);
  }
  const view = { token, expiresAt };
  return { ...state, flow: { at: 'detail', item, evidence, view, draft: null, note } };
}

const REFUSED: Partial<Record<FailureCode, Note>> = {
  stale: 'refusedStale',
  conflict: 'refusedConflict',
  unavailable: 'refusedUnavailable',
};

/** Nothing was recorded for certain. The confirmation is closed and the list is read again. */
function notRecorded(state: State, target: Target, code: FailureCode): State {
  if (code === 'refused') return collapse(state, { note: 'listGone', kept: null });
  const note = REFUSED[code] ?? 'notSent';
  if (isDefinite(code)) return collapse(state, { note, kept: { target, open: null } });
  return send({ ...state, flow: queueFlow() }, { kind: 'load', target, note });
}

function afterPrepare(state: State, { target }: RequestOf<'prepare'>, answer: ReviewAnswer): State {
  if (answer.status === 'decided') return decided(state, answer.item);
  if (answer.status === 'ready' && canSend(state)) {
    const { decision, key, intent, item, proof } = answer;
    const sent = seal({ target, decision, key, intent });
    // From here on only evidence can say that the decision had no effect.
    return sendDecision(state, { target, sent, shown: { item, decision } }, proof, true);
  }
  if (answer.status === 'failed' && (isDefinite(answer.code) || answer.code === 'unavailable')) {
    return notRecorded(state, target, answer.code);
  }
  const { flow } = state;
  return flow.at === 'detail'
    ? { ...state, flow: { ...flow, draft: null, note: 'notSent' } }
    : state;
}

/** An open decision after an answer that is not a result. */
function stillOpen(
  state: State,
  flow: AttemptFlow,
  request: RequestOf<'decide' | 'outcome' | 'renew'>,
  answer: ReviewAnswer
): State {
  const code = answer.status === 'failed' ? answer.code : null;
  if (code && isDefinite(code)) return collapse(state, { note: 'answerRefused' });
  const asked = request.kind === 'outcome';
  const attempt: Attempt = {
    ...flow.attempt,
    // No answer is no check, so it permits no renewal.
    checked: flow.attempt.checked || (asked && answer.status === 'unknown'),
  };
  const note = code && code !== 'lost' ? 'answerRefused' : null;
  // An outcome check changes no permission: a proof that has not expired stays usable.
  return { ...state, flow: { at: 'attempt', attempt, proof: asked ? flow.proof : null, note } };
}

function afterAttempt(
  state: State,
  request: RequestOf<'decide' | 'outcome' | 'renew'>,
  answer: ReviewAnswer
): State {
  const { flow } = state;
  if (flow.at !== 'attempt') return state;
  const { attempt } = flow;
  if (answer.status === 'recorded') {
    const { listId } = attempt.target;
    return done(state, { kind: 'recorded', listId, item: attempt.shown?.item ?? null });
  }
  // Neither the peer's nor the own decision: the answer does not say, and neither does the screen.
  if (answer.status === 'decided') return decided(state, answer.item);
  if (request.kind === 'renew' && answer.status === 'ready') {
    const { item, decision, proof: token, expiresAt } = answer;
    const shown = { ...attempt, shown: { item, decision } };
    return {
      ...state,
      flow: { at: 'attempt', attempt: shown, proof: { token, expiresAt }, note: null },
    };
  }
  const refused = answer.status === 'failed' && answer.code !== 'lost';
  return request.kind === 'decide' && request.first && refused
    ? notRecorded(state, attempt.target, answer.code)
    : stillOpen(state, flow, request, answer);
}

/** The list facts an answer brings, for the one status map. */
function factsOf(answer: ReviewAnswer): readonly { listId: string; current: string }[] {
  if (answer.status === 'recorded') return [answer.effect];
  return 'item' in answer ? [answer.item] : [];
}

/** The late answer of a decision sent in an earlier epoch. Only that it came is used. */
function onLate(state: State, id: number): State {
  const open = state.flow.at === 'attempt' ? state.flow.attempt : state.kept?.open;
  return open?.write === id ? startRead(state, state.reading?.pages ?? FIRST) : state;
}

export function onAnswered(state: State, id: number, answer: ReviewAnswer): State {
  const { request } = state;
  if (request?.id !== id) return onLate(state, id);
  // Answered for another session than the one on the screen: its content is not used.
  if (answer.status !== 'failed' && answer.viewer !== state.viewer) return forgetSession(state);
  const statuses = mergeStatuses(state.statuses, factsOf(answer), 'answer');
  const answered: State = { ...state, request: null, statuses };
  switch (request.kind) {
    case 'load':
      return afterLoad(answered, request, answer);
    case 'prepare':
      return focusOn(afterPrepare(answered, request, answer), 'card');
    default:
      return focusOn(afterAttempt(answered, request, answer), 'card');
  }
}
