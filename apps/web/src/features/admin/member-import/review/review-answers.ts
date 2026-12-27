import { isDefinite, type FailureCode } from '@/components/membership/member-import-answers';
import { seal } from '@/components/membership/member-import-sealed';
import type { ReviewAnswer, ReviewItem, Target } from './review-contract';
import {
  canSend,
  collapse,
  FIRST,
  focusOn,
  queueFlow,
  rules,
  send,
  startRead,
  statusOf,
  write,
  type Flow,
  type Note,
  type Owed,
  type ReviewRequest,
  type State,
} from './review-state';

// What the answer to a request does. Only the review's own answers are decided here; an open
// decision is kept and ended by `member-import-rules`.

type RequestOf<Kind extends ReviewRequest['kind']> = Extract<ReviewRequest, { kind: Kind }>;

/** A decision on the list exists. Its page shows it too, so the lists are read again. */
const done = (state: State, flow: Omit<Extract<Flow, { at: 'done' }>, 'at'>): State =>
  startRead({ ...state, flow: { at: 'done', ...flow } }, FIRST);
const decided = (state: State, item: ReviewItem): State =>
  done(state, { kind: 'decided', listId: item.listId, item });

/** The answer says what became of the list. A receipt needs the decision it is the receipt of. */
function result(state: State, answer: ReviewAnswer, owed: Owed | null): State | null {
  // Neither the peer's nor the own decision: the answer does not say, and neither does the screen.
  if (answer.status === 'decided') return decided(state, answer.item);
  if (answer.status !== 'recorded' || !owed) return null;
  const item = owed.shown?.item ?? null;
  return done(state, { kind: 'recorded', listId: owed.about.listId, item });
}

function afterLoad(state: State, { note }: RequestOf<'load'>, answer: ReviewAnswer): State {
  if (answer.status !== 'pending') {
    const ended = result(state, answer, null);
    if (ended) return ended;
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
  if (isDefinite(code)) return collapse(state, { note, kept: target });
  return send({ ...state, flow: queueFlow() }, { kind: 'load', target, note });
}

function afterPrepare(state: State, { target }: RequestOf<'prepare'>, answer: ReviewAnswer): State {
  const ended = result(state, answer, null);
  if (ended) return ended;
  if (answer.status === 'ready' && canSend(state)) {
    const { decision, key, intent, item, proof } = answer;
    const sent = seal({ target, decision, key, intent });
    return write(state, { sent, about: target, shown: { item, decision } }, proof, target);
  }
  if (answer.status === 'failed' && (isDefinite(answer.code) || answer.code === 'unavailable')) {
    return notRecorded(state, target, answer.code);
  }
  const { flow } = state;
  return flow.at === 'detail'
    ? { ...state, flow: { ...flow, draft: null, note: 'notSent' } }
    : state;
}

/** The list facts an answer brings, for the one status map. */
function factsOf(answer: ReviewAnswer): readonly { listId: string; current: string }[] {
  if (answer.status === 'recorded') return [answer.effect];
  return 'item' in answer ? [answer.item] : [];
}

export const onAnswered = (state: State, id: number, answer: ReviewAnswer): State =>
  rules.answered(state, id, answer, {
    facts: factsOf,
    result,
    unsent: notRecorded,
    // Own choice and reason come back only with the `ready` answer of their own renewal.
    renewed: told =>
      told.status === 'ready'
        ? {
            shown: { item: told.item, decision: told.decision },
            proof: { token: told.proof, expiresAt: told.expiresAt },
          }
        : null,
    // The list is opened again by its id; a confirmation is given again by the person.
    overtaken: (idle, request) => {
      const { flow } = idle;
      if (request.kind === 'load') {
        const { target, note } = request;
        return send({ ...idle, flow: queueFlow() }, { kind: 'load', target, note });
      }
      const closed =
        flow.at === 'detail' ? { ...flow, draft: null, note: 'notSent' as const } : flow;
      return focusOn({ ...idle, flow: closed }, 'card');
    },
    own: (idle, request) =>
      request.kind === 'load'
        ? afterLoad(idle, request, answer)
        : focusOn(afterPrepare(idle, request, answer), 'card'),
  });
