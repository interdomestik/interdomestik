import type { FailureCode } from '@/components/membership/member-import-answers';
import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ReviewAnswer, ReviewItem } from './review-contract';
import {
  canSend,
  FIRST,
  focusOn,
  forgetSession,
  pagesOf,
  queueFlow,
  send,
  startRead,
  statusOf,
  type Attempt,
  type Flow,
  type Note,
  type ReviewRequest,
  type State,
} from './review-state';

// What the answer to the current request does. A decision that was sent stays unresolved until its
// receipt or the terminal state of the list is found; no refusal, expiry or new proof settles it.

type RequestOf<Kind extends ReviewRequest['kind']> = Extract<ReviewRequest, { kind: Kind }>;
type AttemptFlow = Extract<Flow, { at: 'attempt' }>;
type Answer<Status extends ReviewAnswer['status']> = Extract<ReviewAnswer, { status: Status }>;

const isRefused = (answer: ReviewAnswer) => answer.status === 'failed' && answer.code === 'refused';

/** The list or its receipt is outside the live delegation. Nothing is shown until that is read. */
const confirmScope = (state: State): State => startRead(state, pagesOf(state), { conceal: true });

/** A decision on the list exists. Its page shows it too, so the lists are read again. */
const decided = (state: State, item: ReviewItem): State =>
  startRead(focusOn({ ...state, flow: { at: 'done', kind: 'decided', item } }, 'card'), FIRST);

function detail(state: State, answer: Answer<'pending'>, note: Note | null): State {
  const { item, evidence, view: token, expiresAt } = answer;
  // A newer answer already brought its decision; this one is older.
  if (statusOf(state, item) !== 'pending') {
    return startRead({ ...state, flow: queueFlow() }, FIRST);
  }
  const view = { token, expiresAt };
  return { ...state, flow: { at: 'detail', item, evidence, view, draft: null, note } };
}

function afterLoad(state: State, { note }: RequestOf<'load'>, answer: ReviewAnswer): State {
  if (answer.status === 'pending') return focusOn(detail(state, answer, note), 'card');
  if (answer.status === 'decided') return decided(state, answer.item);
  if (isRefused(answer)) {
    return confirmScope(focusOn({ ...state, flow: queueFlow('listGone') }, 'card'));
  }
  return focusOn({ ...state, flow: queueFlow(note ?? 'loadFailed') }, 'card');
}

const REFUSED: Partial<Record<FailureCode, Note>> = {
  stale: 'refusedStale',
  conflict: 'refusedConflict',
  unavailable: 'refusedUnavailable',
};

/** Nothing was recorded for certain. The old confirmation is closed and the list is read again. */
function readAgain(state: State, request: RequestOf<'prepare' | 'decide'>, note: Note): State {
  const { target } = request.kind === 'prepare' ? request : request.original;
  return send(focusOn({ ...state, flow: queueFlow() }, 'card'), { kind: 'load', target, note });
}

function afterPrepare(state: State, request: RequestOf<'prepare'>, answer: ReviewAnswer): State {
  if (answer.status === 'decided') return decided(state, answer.item);
  if (isRefused(answer)) {
    return confirmScope(focusOn({ ...state, flow: queueFlow('listGone') }, 'card'));
  }
  if (answer.status === 'ready' && canSend(state)) {
    const { target, decision } = request;
    const { key, intent, item, proof } = answer;
    const attempt: Attempt = { target, decision, key, intent, item, asked: false };
    // From here on only evidence can say that the decision had no effect.
    const sent: State = { ...state, flow: { at: 'attempt', attempt, proof: null, note: null } };
    return send(sent, { kind: 'decide', original: attempt, proof, first: true });
  }
  const note = answer.status === 'failed' && REFUSED[answer.code];
  if (note) return readAgain(state, request, note);
  const { flow } = state;
  if (flow.at !== 'detail') return state;
  return focusOn({ ...state, flow: { ...flow, draft: null, note: 'notSent' } }, 'card');
}

function open(state: State, flow: AttemptFlow, patch: Partial<AttemptFlow>): State {
  const attempt = { ...flow.attempt, asked: true, ...patch.attempt };
  return { ...state, flow: { ...flow, proof: null, note: null, ...patch, attempt } };
}

/** An unresolved decision after a refusal, or after no answer at all. */
function stillOpen(
  state: State,
  flow: AttemptFlow,
  answer: ReviewAnswer,
  kept: Note | null = null
): State {
  const code = answer.status === 'failed' ? answer.code : 'lost';
  const next = open(state, flow, { note: code === 'lost' ? kept : 'answerRefused' });
  if (code === 'refused') return confirmScope(next);
  return code === 'conflict' ? startRead(next, pagesOf(next)) : next;
}

function renewed(state: State, flow: AttemptFlow, answer: Answer<'ready'>): State {
  const { key, intent, item, proof: token, expiresAt } = answer;
  const attempt = { ...flow.attempt, key, intent, item, asked: true };
  return open(state, flow, { attempt, proof: { token, expiresAt } });
}

function afterAttempt(
  state: State,
  request: RequestOf<'decide' | 'outcome' | 'renew'>,
  answer: ReviewAnswer
): State {
  const { flow } = state;
  if (flow.at !== 'attempt') return state;
  if (answer.status === 'recorded') {
    const { item, target, decision, key, intent } = flow.attempt;
    const origin = { target, decision, key, intent };
    return startRead({ ...state, flow: { at: 'done', kind: 'recorded', item, origin } }, FIRST);
  }
  // Neither the peer's nor the own decision: the answer does not say, and neither does the screen.
  if (answer.status === 'decided') return decided(state, answer.item);
  if (request.kind === 'renew' && answer.status === 'ready') return renewed(state, flow, answer);
  if (request.kind === 'decide' && request.first) {
    if (answer.status !== 'failed' || answer.code === 'lost') {
      return open(state, flow, { attempt: { ...flow.attempt, asked: false } });
    }
    // The first dispatch was refused, so this decision was certainly not recorded.
    if (isRefused(answer)) return confirmScope({ ...state, flow: queueFlow('listGone') });
    return readAgain(state, request, REFUSED[answer.code] ?? 'notSent');
  }
  const next = stillOpen(state, flow, answer);
  // An outcome check changes no permission: a proof that has not expired stays usable.
  return request.kind === 'outcome' && next.flow.at === 'attempt'
    ? { ...next, flow: { ...next.flow, proof: flow.proof } }
    : next;
}

/** The server's word on a card the fresh lists could not confirm. It moves no focus. */
function afterVerify(state: State, { shown }: RequestOf<'verify'>, answer: ReviewAnswer): State {
  const failed = answer.status === 'failed' ? answer.code : null;
  if (shown.at === 'done') {
    if (answer.status === 'decided') return { ...state, flow: { ...shown, item: answer.item } };
    const confirmed = shown.kind === 'recorded' && answer.status === 'recorded';
    return confirmed ? state : { ...state, flow: queueFlow('resultCleared') };
  }
  if (failed === 'lost' || failed === 'unavailable') {
    return { ...state, scope: { ...state.scope, read: 'failed', concealed: true } };
  }
  if (shown.at === 'detail') {
    if (answer.status === 'pending') return detail(state, answer, shown.note);
    if (answer.status !== 'decided') return { ...state, flow: queueFlow('listGone') };
    return { ...state, flow: { at: 'done', kind: 'decided', item: answer.item } };
  }
  if (failed === 'refused') return { ...state, flow: queueFlow('openDropped') };
  if (answer.status !== 'recorded' && answer.status !== 'decided') {
    return stillOpen(state, shown, answer, shown.note);
  }
  const request = { id: 0, kind: 'outcome', original: shown.attempt } as const;
  return { ...afterAttempt(state, request, answer), focus: state.focus };
}

/** The list facts an answer brings, for the one status map. */
function factsOf(answer: ReviewAnswer): readonly { listId: string; current: string }[] {
  if (answer.status === 'recorded') return [answer.effect];
  return 'item' in answer ? [answer.item] : [];
}

export function onAnswered(state: State, id: number, answer: ReviewAnswer): State {
  const { request } = state;
  if (request?.id !== id) return state;
  const idle: State = { ...state, request: null };
  if (answer.status !== 'failed' && answer.viewer !== state.epoch) {
    // Answered for another session than the one on the screen: its content is not used.
    return startRead(forgetSession(idle), FIRST);
  }
  const answered: State = {
    ...idle,
    statuses: mergeStatuses(state.statuses, factsOf(answer), 'answer'),
  };
  const next = afterRequest(answered, request, answer);
  // An answer to a decision sent before a resume is shown once the present scope confirms it, and
  // a refused confirmation means that the scope has changed again.
  const outdated =
    request.kind === 'verify' ? isRefused(answer) : request.kind === 'decide' && request.carried;
  return outdated ? confirmScope(next) : next;
}

function afterRequest(answered: State, request: ReviewRequest, answer: ReviewAnswer): State {
  switch (request.kind) {
    case 'load':
      return afterLoad(answered, request, answer);
    case 'prepare':
      return afterPrepare(answered, request, answer);
    case 'verify':
      return afterVerify(answered, request, answer);
    default:
      return focusOn(afterAttempt(answered, request, answer), 'card');
  }
}
