import { onAnswered } from './staff-import-answers';
import type { Source } from './staff-import-contract';
import { onListed } from './staff-import-scope';
import {
  canCorrect,
  chosenEntity,
  emptyFlow,
  focusOn,
  isIdle,
  startRead,
  type Attempt,
  type Draft,
  type Event,
  type Flow,
  type ImportRequest,
  type State,
} from './staff-import-state';

// The user's own actions. An action the current state does not allow changes nothing, so a stale
// control or a second click cannot start anything.

type Unsent<T> = T extends unknown ? Omit<T, 'id'> : never;

function send(state: State, request: Unsent<ImportRequest>): State {
  const id = state.sequence + 1;
  return focusOn({ ...state, sequence: id, request: { ...request, id } }, 'card');
}

const editDraft = (state: State, edit: (draft: Draft) => Draft): State =>
  state.flow.at === 'choose' && state.request === null
    ? { ...state, flow: { ...state.flow, draft: edit(state.flow.draft), note: null } }
    : state;

function check(state: State): State {
  const { flow, scope } = state;
  const entity = chosenEntity(state);
  if (flow.at !== 'choose' || !isIdle(state) || scope.read !== 'ready' || !entity) return state;
  const { file, predecessor } = flow.draft;
  if (!file) return focusOn({ ...state, flow: { ...flow, note: 'noFile' } }, 'file');
  return send(
    { ...state, flow: { ...flow, note: null } },
    { kind: 'check', source: { file, entity, predecessor } }
  );
}

function submit(state: State, verified: boolean): State {
  const { flow, scope } = state;
  if (flow.at !== 'attempt' || !flow.proof || !verified) return state;
  if (!isIdle(state) || scope.read !== 'ready') return state;
  const wasUnresolved = flow.attempt.unresolved;
  // Marked before the request leaves: from here on only evidence can say it had no effect.
  const attempt: Attempt = { ...flow.attempt, unresolved: true };
  return send(
    { ...state, flow: { ...flow, attempt, proof: null, note: null, preview: null } },
    { kind: 'submit', original: attempt, proof: flow.proof.token, wasUnresolved }
  );
}

function correct(state: State, listId: string): State {
  const item = state.scope.list?.submissions.find(shown => shown.listId === listId);
  if (!item || !canCorrect(state, item)) return state;
  const draft: Draft = { file: null, entity: item.entity, predecessor: item };
  return focusOn({ ...state, flow: { at: 'choose', draft, note: null } }, 'card');
}

function leave(state: State, confirmed: boolean): State {
  const { flow } = state;
  if (flow.at === 'choose' || !isIdle(state)) return state;
  const unresolved = flow.at === 'attempt' && flow.attempt.unresolved;
  if (unresolved && !confirmed) return state;
  let origin: Source | null = null;
  if (flow.at === 'attempt') origin = flow.attempt;
  else if (flow.at === 'blocked') origin = flow.source;
  // A correction stays one while its file is replaced, unless it may already be used up.
  const next: Flow =
    origin && !unresolved
      ? {
          at: 'choose',
          draft: { file: null, entity: origin.entity, predecessor: origin.predecessor },
          note: flow.at === 'blocked' ? flow.note : null,
        }
      : emptyFlow();
  const left = focusOn({ ...state, flow: next }, 'card');
  // If the abandoned submission was recorded after all, the first page shows it.
  return unresolved ? startRead(left, 1) : left;
}

function expire(state: State, token: string): State {
  const { flow } = state;
  if (flow.at !== 'attempt' || flow.proof?.token !== token) return state;
  const { unresolved } = flow.attempt;
  const attempt = { ...flow.attempt, asked: unresolved || flow.attempt.asked };
  return { ...state, flow: { ...flow, attempt, proof: null, note: unresolved ? null : 'stale' } };
}

export function reduce(state: State, event: Event): State {
  const { flow } = state;
  switch (event.type) {
    case 'listed':
      return onListed(state, event.id, event.answer);
    case 'answered':
      return onAnswered(state, event.id, event.answer, event.copy);
    case 'resume': {
      // A result that was being re-read needs the newer scope first.
      const request = state.request?.kind === 'verify' ? null : state.request;
      const page = state.reading?.page ?? state.scope.page;
      return startRead({ ...state, request }, page, { conceal: true });
    }
    case 'retry':
      return startRead(state, state.scope.page, { retried: true });
    case 'page':
      return state.scope.concealed ? state : startRead(state, event.page);
    case 'chooseFile':
      // Allowed while the scope is read again: closing the file dialog is itself a resume.
      return editDraft(state, draft => ({
        ...draft,
        file: event.file,
        entity: chosenEntity(state),
      }));
    case 'chooseEntity':
      return editDraft(state, draft => ({ ...draft, entity: event.entity, predecessor: null }));
    case 'cancelCorrection':
      return editDraft(state, draft => ({ ...draft, predecessor: null }));
    case 'correct':
      return correct(state, event.listId);
    case 'check':
      return check(state);
    case 'submit':
      return submit(state, event.verified);
    case 'outcome':
      return flow.at === 'attempt' && flow.attempt.unresolved && isIdle(state)
        ? send(state, { kind: 'outcome', original: flow.attempt })
        : state;
    case 'renew':
      return flow.at === 'attempt' &&
        !flow.proof &&
        (flow.attempt.asked || !flow.attempt.unresolved) &&
        isIdle(state)
        ? send(state, { kind: 'renew', original: flow.attempt })
        : state;
    case 'leave':
      return leave(state, event.confirmed);
    case 'expired':
      return expire(state, event.token);
  }
}
