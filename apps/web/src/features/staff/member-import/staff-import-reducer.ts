import { seal } from '@/components/membership/member-import-sealed';
import { onAnswered } from './staff-import-answers';
import { onListed } from './staff-import-scope';
import {
  canCorrect,
  chosenEntity,
  collapse,
  draftOf,
  emptyFlow,
  focusOn,
  isIdle,
  pageOf,
  send,
  sendSubmission,
  startRead,
  type Draft,
  type Event,
  type Flow,
  type State,
} from './staff-import-state';

// The user's own actions. An action the current state does not allow changes nothing, so a stale
// control or a second click cannot start anything.

const act: typeof send = (state, request) => focusOn(send(state, request), 'card');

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
  return act(
    { ...state, flow: { ...flow, note: null } },
    { kind: 'check', source: { file, entity, predecessor } }
  );
}

function submit(state: State, verified: boolean): State {
  const { flow, scope } = state;
  if (!verified || !isIdle(state) || scope.read !== 'ready') return state;
  const sending = focusOn(state, 'card');
  if (flow.at === 'attempt' && flow.proof) {
    return sendSubmission(sending, flow.attempt, flow.proof.token, null);
  }
  if (flow.at !== 'checked') return state;
  const { source, ready } = flow;
  const { file, entity } = source;
  const predecessor = source.predecessor?.listId ?? null;
  const { key, intent, groups, proof } = ready;
  const sent = seal({ file, entity, predecessor, key, intent });
  const shown = { fileName: file.name, entity, predecessor, groups };
  return sendSubmission(sending, { sent, shown }, proof, source);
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
  const unresolved = flow.at === 'attempt';
  if (unresolved && !confirmed) return state;
  const draft = draftOf(state);
  // A correction stays one while its file is replaced.
  const note = flow.at === 'blocked' ? flow.note : null;
  const next: Flow = draft ? { at: 'choose', draft: { ...draft, file: null }, note } : emptyFlow();
  const left = focusOn({ ...state, flow: next }, 'card');
  // If the abandoned submission was recorded after all, the first page shows it.
  return unresolved ? startRead(left, 1) : left;
}

function expire(state: State, token: string): State {
  const { flow } = state;
  if (flow.at === 'checked' && flow.ready.proof === token) {
    // Nothing was sent. The selection stays, and the person checks it again.
    return { ...state, flow: { at: 'choose', draft: flow.source, note: 'stale' } };
  }
  if (flow.at !== 'attempt' || flow.proof?.token !== token) return state;
  return { ...state, flow: { ...flow, proof: null, note: 'renewalEnded' } };
}

/** Also while the history is read again: closing the file dialog is itself a return. */
function chooseFile(state: State, file: File | null): State {
  const { scope, kept } = state;
  if (scope.list) {
    return editDraft(state, draft => ({ ...draft, file, entity: chosenEntity(state) }));
  }
  if (kept && 'sent' in kept) return state;
  return { ...state, kept: { entity: '', predecessor: null, ...kept, file } };
}

export function reduce(state: State, event: Event): State {
  const { flow } = state;
  switch (event.type) {
    case 'listed':
      return onListed(state, event.id, event.answer);
    case 'answered':
      return onAnswered(state, event.id, event.answer, event.copy);
    case 'resume':
      return collapse(state);
    case 'retry':
      return startRead(state, pageOf(state), true);
    case 'page':
      return collapse(state, { page: event.page });
    case 'chooseFile':
      return event.viewer === state.viewer ? chooseFile(state, event.file) : state;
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
      return flow.at === 'attempt' && isIdle(state)
        ? act(state, { kind: 'outcome', sent: flow.attempt.sent })
        : state;
    case 'renew':
      return flow.at === 'attempt' && !flow.proof && flow.attempt.checked && isIdle(state)
        ? act(state, { kind: 'renew', sent: flow.attempt.sent })
        : state;
    case 'leave':
      return leave(state, event.confirmed);
    case 'expired':
      return expire(state, event.token);
  }
}
