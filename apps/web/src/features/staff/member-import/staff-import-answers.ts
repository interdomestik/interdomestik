import { isDefinite } from '@/components/membership/member-import-answers';
import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ImportAnswer, Source } from './staff-import-contract';
import {
  collapse,
  focusOn,
  forgetSession,
  pageOf,
  startRead,
  type Attempt,
  type Flow,
  type ImportRequest,
  type Note,
  type State,
} from './staff-import-state';

// What the answer to the current request does. A submission that was sent stays open until a
// receipt, or the same content under another key, is found.

type RequestOf<Kind extends ImportRequest['kind']> = Extract<ImportRequest, { kind: Kind }>;
type AttemptFlow = Extract<Flow, { at: 'attempt' }>;
type Unfound = Exclude<ImportAnswer, { status: 'found' }>;

/** Nothing was recorded for certain. Back to the selection, without the facts it was checked with. */
function chooseAgain(state: State, { file, entity, predecessor }: Source, answer: Unfound): State {
  const code = answer.status === 'failed' ? answer.code : 'lost';
  const note: Note = code === 'lost' ? 'failed' : code;
  // After a refusal of the content the corrected file must be chosen again.
  const kept = code === 'conflict' || code === 'invalid' ? null : file;
  const draft = { file: kept, entity, predecessor };
  const chosen: State = { ...state, flow: { at: 'choose', draft, note } };
  return isDefinite(code) ? collapse(chosen, { note }) : chosen;
}

function afterCheck(state: State, source: Source, answer: Unfound): State {
  switch (answer.status) {
    case 'format':
      return { ...state, flow: { at: 'blocked', source, preview: answer.preview, note: null } };
    case 'eligible':
      return { ...state, flow: { at: 'checked', source, ready: answer.ready } };
    default:
      return chooseAgain(state, source, answer);
  }
}

/** An open submission after an answer that is not a result. */
function stillOpen(
  state: State,
  flow: AttemptFlow,
  request: Exclude<ImportRequest, { kind: 'check' }>,
  answer: Unfound
): State {
  const code = answer.status === 'failed' ? answer.code : null;
  if (code && isDefinite(code)) return collapse(state, { note: 'answerRefused' });
  const asked = request.kind === 'outcome';
  const attempt: Attempt = {
    ...flow.attempt,
    // No answer is no check, so it permits no renewal.
    checked: flow.attempt.checked || (asked && answer.status === 'unknown'),
  };
  return {
    ...state,
    flow: {
      at: 'attempt',
      attempt,
      // An outcome check changes no permission: a proof that has not expired stays usable.
      proof: asked ? flow.proof : null,
      note: code && code !== 'lost' ? 'answerRefused' : null,
      preview: answer.status === 'format' ? answer.preview : null,
    },
  };
}

function afterAttempt(
  state: State,
  request: RequestOf<'submit' | 'outcome' | 'renew'>,
  answer: Unfound
): State {
  const { flow } = state;
  if (flow.at !== 'attempt') return state;
  if (request.kind === 'renew' && answer.status === 'eligible' && answer.original) {
    const { proof: token, expiresAt, groups } = answer.ready;
    const attempt = { ...flow.attempt, shown: { ...answer.original, groups } };
    const proof = { token, expiresAt };
    return { ...state, flow: { at: 'attempt', attempt, proof, note: null, preview: null } };
  }
  const refused = answer.status === 'failed' && answer.code !== 'lost';
  return request.kind === 'submit' && request.first && refused
    ? chooseAgain(state, request.first, answer)
    : stillOpen(state, flow, request, answer);
}

/** The late answer of a submission sent in an earlier epoch. Only that it came is used. */
function onLate(state: State, id: number): State {
  const { flow, kept } = state;
  let write = kept && 'write' in kept ? kept.write : null;
  if (flow.at === 'attempt') write = flow.attempt.write;
  return write === id ? startRead(state, pageOf(state)) : state;
}

export function onAnswered(state: State, id: number, answer: ImportAnswer, copy?: File): State {
  const { request } = state;
  if (request?.id !== id) return onLate(state, id);
  if (answer.status !== 'failed' && answer.viewer !== null && answer.viewer !== state.viewer) {
    // Answered for another session than the one on the screen: its content is not used.
    return forgetSession(state);
  }
  const facts = answer.status === 'found' ? answer.lists : [];
  const statuses = mergeStatuses(state.statuses, facts, 'answer');
  const answered: State = { ...state, request: null, statuses };
  if (answer.status === 'found') {
    const listIds = answer.lists.map(item => item.listId);
    const flow = { at: 'done', kind: answer.kind, listIds } as const;
    return focusOn(startRead({ ...answered, flow }, 1), 'card');
  }
  const next =
    request.kind === 'check'
      ? afterCheck(answered, { ...request.source, file: copy ?? request.source.file }, answer)
      : afterAttempt(answered, request, answer);
  return focusOn(next, 'card');
}
