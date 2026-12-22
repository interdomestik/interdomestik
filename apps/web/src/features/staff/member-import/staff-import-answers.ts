import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ImportAnswer, Source } from './staff-import-contract';
import {
  emptyFlow,
  focusOn,
  forgetSession,
  startRead,
  type Attempt,
  type Flow,
  type ImportRequest,
  type Note,
  type State,
} from './staff-import-state';

// What the answer to the current request does. An unresolved attempt leaves this file unresolved
// unless a receipt, or the same content under another key, was found.

type AttemptFlow = Extract<Flow, { at: 'attempt' }>;
type Unfound = Exclude<ImportAnswer, { status: 'found' }>;
type Found = Extract<ImportAnswer, { status: 'found' }>;

function noteOf(answer: Unfound): Note {
  if (answer.status !== 'failed') return 'failed';
  return answer.code === 'lost' ? 'failed' : answer.code;
}

/** Back to the selection. After a refusal of the content the corrected file must be chosen again. */
function chooseAgain({ file, entity, predecessor }: Source, note: Note): Flow {
  const again = note === 'conflict' || note === 'invalid';
  return { at: 'choose', draft: { file: again ? null : file, entity, predecessor }, note };
}

/** An attempt without proof. Nothing of it was recorded, or its outcome is still open. */
const withoutProof = (attempt: Attempt, note: Note | null): AttemptFlow => ({
  at: 'attempt',
  attempt,
  proof: null,
  note,
  preview: null,
});

/** Where an attempt that certainly recorded nothing continues. */
function refusedFlow(attempt: Attempt, note: Note): Flow {
  const renewable = note === 'stale' || note === 'unavailable' || note === 'failed';
  return renewable ? withoutProof(attempt, note) : chooseAgain(attempt, note);
}

/** An unresolved attempt after any answer that is not a result. A refusal says nothing about it. */
function stillOpen(attempt: Attempt, answer: Unfound): AttemptFlow {
  const refused = answer.status === 'failed' && answer.code !== 'lost';
  return withoutProof({ ...attempt, asked: true }, refused ? 'answerRefused' : null);
}

function afterCheck(source: Source, copy: File, answer: Unfound): Flow {
  if (answer.status === 'format') {
    const { preview } = answer;
    return { at: 'blocked', source: { ...source, file: copy }, preview, note: null };
  }
  if (answer.status !== 'eligible') return chooseAgain(source, noteOf(answer));
  const { key, intent, proof, expiresAt, groups } = answer.ready;
  return {
    at: 'attempt',
    attempt: { ...source, file: copy, key, intent, groups, unresolved: false, asked: false },
    proof: { token: proof, expiresAt },
    note: null,
    preview: null,
  };
}

function afterSubmit(
  { original, wasUnresolved }: Extract<ImportRequest, { kind: 'submit' }>,
  answer: Unfound
): Flow {
  // No answer, or one that settles nothing: the submission may have been recorded.
  if (answer.status !== 'failed' || answer.code === 'lost') {
    return withoutProof({ ...original, unresolved: true, asked: wasUnresolved }, null);
  }
  if (wasUnresolved) return stillOpen(original, answer);
  return refusedFlow({ ...original, unresolved: false }, answer.code);
}

function afterRenewal(original: Attempt, answer: Unfound): Flow {
  if (answer.status === 'eligible') {
    const { key, intent, proof, expiresAt, groups } = answer.ready;
    return {
      at: 'attempt',
      attempt: { ...original, key, intent, groups },
      proof: { token: proof, expiresAt },
      note: null,
      preview: null,
    };
  }
  if (answer.status === 'format') {
    return original.unresolved
      ? { ...withoutProof(original, null), preview: answer.preview }
      : { at: 'blocked', source: original, preview: answer.preview, note: null };
  }
  return original.unresolved ? stillOpen(original, answer) : refusedFlow(original, noteOf(answer));
}

/** The outcome check changes no permission: a proof that has not expired stays usable. */
function afterOutcome(flow: Flow, original: Attempt, answer: Unfound): Flow {
  const open = stillOpen(original, answer);
  return flow.at === 'attempt' ? { ...open, proof: flow.proof } : open;
}

function onFound(state: State, request: ImportRequest, answer: Found, copy?: File): State {
  const listIds = answer.lists.map(item => item.listId);
  const statuses = mergeStatuses(state.statuses, answer.lists, 'answer');
  if (request.kind === 'verify') {
    // The same result, confirmed for the present authority. Nothing moves the focus.
    return { ...state, statuses, flow: { ...request.result, listIds } };
  }
  const flow: Flow =
    request.kind !== 'check' && answer.kind === 'recorded'
      ? { at: 'done', kind: 'recorded', listIds, origin: request.original }
      : { at: 'done', kind: 'existing', listIds, origin: sourceOf(request, copy) };
  return startRead(focusOn({ ...state, statuses, flow }, 'card'), 1);
}

function sourceOf(request: Exclude<ImportRequest, { kind: 'verify' }>, copy?: File): Source {
  if (request.kind !== 'check') return request.original;
  return copy ? { ...request.source, file: copy } : request.source;
}

export function onAnswered(state: State, id: number, answer: ImportAnswer, copy?: File): State {
  const { request } = state;
  if (request?.id !== id) return state;
  const answered: State = { ...state, request: null };
  if (answer.status !== 'failed' && answer.viewer !== null && answer.viewer !== state.epoch) {
    // Answered for another session than the one on the screen: its content is not used.
    return startRead(forgetSession(answered), 1);
  }
  if (answer.status === 'found') return onFound(answered, request, answer, copy);
  if (request.kind === 'verify') return { ...answered, flow: emptyFlow('resultCleared') };

  const flow = ((): Flow => {
    switch (request.kind) {
      case 'check':
        return afterCheck(request.source, copy ?? request.source.file, answer);
      case 'submit':
        return afterSubmit(request, answer);
      case 'renew':
        return afterRenewal(request.original, answer);
      case 'outcome':
        return afterOutcome(state.flow, request.original, answer);
    }
  })();
  const next = focusOn({ ...answered, flow }, 'card');
  // These refusals mean the shown assignments or corrections may be out of date.
  const outdated =
    answer.status === 'failed' && (answer.code === 'conflict' || answer.code === 'refused');
  return outdated ? startRead(next, state.reading?.page ?? state.scope.page) : next;
}
