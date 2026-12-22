import { permits } from '@/components/membership/member-import-rules';
import { seal } from '@/components/membership/member-import-sealed';
import { onAnswered } from './staff-import-answers';
import { onListed } from './staff-import-scope';
import {
  canCorrect,
  canSend,
  chosenEntity,
  collapse,
  draftOf,
  emptyFlow,
  focusOn,
  isIdle,
  pagesOf,
  rules,
  send,
  startRead,
  write,
  type Draft,
  type Event,
  type Flow,
  type State,
} from './staff-import-state';

// The user's own actions. An action the current state does not allow changes nothing, so a stale
// control or a second click cannot start anything.

const editDraft = (state: State, edit: (draft: Draft) => Draft): State =>
  state.flow.at === 'choose' && state.request === null
    ? { ...state, flow: { ...state.flow, draft: edit(state.flow.draft), note: null } }
    : state;

function check(state: State): State {
  const { flow } = state;
  const entity = chosenEntity(state);
  if (flow.at !== 'choose' || !canSend(state) || !entity) return state;
  const { file, predecessor } = flow.draft;
  if (!file) return focusOn({ ...state, flow: { ...flow, note: 'noFile' } }, 'file');
  const checking: State = { ...state, flow: { ...flow, note: null } };
  return focusOn(send(checking, { kind: 'check', source: { file, entity, predecessor } }), 'card');
}

function submit(state: State, verified: boolean): State {
  const { flow, owed } = state;
  if (!verified) return state;
  if (owed) return rules.again(state);
  if (flow.at !== 'checked' || !canSend(state)) return state;
  const { source, ready } = flow;
  const { file, entity } = source;
  const predecessor = source.predecessor?.listId ?? null;
  const { key, intent, groups, proof } = ready;
  const sent = seal({ file, entity, predecessor, key, intent });
  const shown = { fileName: file.name, entity, predecessor, groups };
  return write(focusOn(state, 'card'), { sent, about: null, shown }, proof, source);
}

function correct(state: State, listId: string): State {
  const item = state.scope.lists?.submissions.find(shown => shown.listId === listId);
  if (!item || !canCorrect(state, item)) return state;
  const draft: Draft = { file: null, entity: item.entity, predecessor: item };
  return focusOn({ ...state, flow: { at: 'choose', draft, note: null } }, 'card');
}

function leave(state: State, confirmed: boolean): State {
  const { flow, owed } = state;
  if (owed) return rules.abandon(state, confirmed);
  if (flow.at === 'choose' || !isIdle(state)) return state;
  const draft = draftOf(state);
  // A correction stays one while its file is replaced.
  const note = flow.at === 'blocked' ? flow.note : null;
  const next: Flow = draft ? { at: 'choose', draft: { ...draft, file: null }, note } : emptyFlow();
  return focusOn({ ...state, flow: next }, 'card');
}

function expire(state: State, token: string): State {
  const { flow } = state;
  if (flow.at !== 'checked' || flow.ready.proof !== token) return rules.expired(state, token);
  // Nothing was sent. The selection stays, and the person checks it again.
  return { ...state, flow: { at: 'choose', draft: flow.source, note: 'stale' } };
}

const EXPLAINED = new Set<unknown>(['correctionUsed', 'correctionUnconfirmed', 'entityGone']);

/**
 * Also while the history is read again: closing the file dialog is itself a return. The file counts
 * only for the session and the selection its dialog was opened for, the entity and the returned
 * list. If that is not the present selection the file is dropped, and the card says so unless it
 * already says what ended the selection. So no file becomes a new list, or one of another entity.
 */
function chooseFile(state: State, event: Extract<Event, { type: 'chooseFile' }>): State {
  const { scope, kept, flow } = state;
  const { file, viewer, entity, corrects } = event;
  if (viewer !== state.viewer || flow.at !== 'choose' || state.request !== null) return state;
  const dropped: State = {
    ...state,
    flow: { ...flow, note: EXPLAINED.has(flow.note) ? flow.note : 'fileNotTaken' },
  };
  if (scope.lists) {
    const present = (flow.draft.predecessor?.listId ?? null) === corrects;
    if (!present || chosenEntity(state) !== entity) return dropped;
    return editDraft(state, chosen => ({ ...chosen, file, entity }));
  }
  // The history is being read: the selection is the kept one, and the fresh history decides on it.
  const own = kept ?? { file: null, entity: '', predecessor: null };
  if (own.predecessor !== corrects || (own.entity && own.entity !== entity)) return dropped;
  return { ...state, kept: { ...own, entity, file } };
}

export function reduce(state: State, event: Event): State {
  if (!permits(state, event)) return state;
  switch (event.type) {
    case 'listed':
      return onListed(state, event.id, event.answer);
    case 'answered':
      return onAnswered(state, event.id, event.answer, event.copy);
    case 'resume':
      return collapse(state);
    case 'retry':
      return startRead(state, pagesOf(state), true);
    case 'page':
      return collapse(state, { pages: event.page });
    case 'chooseFile':
      return chooseFile(state, event);
    case 'chooseEntity':
      // Only an entity of the fresh history can be chosen.
      return state.scope.lists?.entities.some(({ id }) => id === event.entity)
        ? editDraft(state, ({ file, predecessor }) => ({
            // A file that was chosen as a correction goes with it.
            file: predecessor ? null : file,
            entity: event.entity,
            predecessor: null,
          }))
        : state;
    case 'cancelCorrection':
      // The file was chosen as the corrected version of that list, so a new list is chosen anew.
      return editDraft(state, draft => ({ ...draft, file: null, predecessor: null }));
    case 'correct':
      return correct(state, event.listId);
    case 'check':
      return check(state);
    case 'submit':
      return submit(state, event.verified);
    case 'outcome':
    case 'renew':
      return rules.ask(state, event.type);
    case 'leave':
      return leave(state, event.confirmed);
    case 'expired':
      return expire(state, event.token);
  }
}
