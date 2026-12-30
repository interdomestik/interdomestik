import { permits } from '@/components/membership/member-import-rules';
import { seal } from '@/components/membership/member-import-sealed';
import { onAnswered } from './staff-import-answers';
import { onListed } from './staff-import-scope';
import {
  canCorrect,
  canSend,
  collapse,
  draftOf,
  emptyFlow,
  focusOn,
  isIdle,
  pagesOf,
  reselect,
  rules,
  send,
  soleEntity,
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

/** The person changes the selection of the form. See `reselect`. */
const reselected = (
  state: State,
  to: (draft: Draft) => Pick<Draft, 'entity' | 'predecessor'>
): State =>
  state.flow.at === 'choose' && state.request === null
    ? { ...state, flow: reselect(state.flow.draft, to(state.flow.draft)) }
    : state;

function check(state: State, { of, copy }: Extract<Event, { type: 'check' }>): State {
  const { flow } = state;
  // The entity is the one the draft holds: a file is never checked under one worked out here.
  if (flow.at !== 'choose' || !canSend(state) || !flow.draft.entity) return state;
  const { file, entity, predecessor } = flow.draft;
  if (file !== of) return state;
  if (!file) return focusOn({ ...state, flow: { ...flow, note: 'noFile' } }, 'file');
  const checking: State = { ...state, flow: { ...flow, note: null } };
  return focusOn(
    send(checking, { kind: 'check', of: file, source: { file: copy, entity, predecessor } }),
    'card'
  );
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
  const before = draftOf(state) ?? { file: null, entity: '', predecessor: null };
  const flow = reselect(before, { entity: item.entity, predecessor: item });
  return focusOn({ ...state, flow }, 'card');
}

function leave(state: State, confirmed: boolean): State {
  const { flow, owed } = state;
  if (owed) return rules.abandon(state, confirmed);
  if (confirmed) return state;
  if (flow.at === 'choose' || !isIdle(state)) return state;
  const draft = draftOf(state);
  // A correction stays one while its file is replaced.
  const note = flow.at === 'blocked' ? flow.note : null;
  const fresh = emptyFlow(null, soleEntity(state.scope.lists));
  const next: Flow = draft ? { at: 'choose', draft: { ...draft, file: null }, note } : fresh;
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
  // The history is being read: the selection is the kept one, and the fresh history decides on it.
  const own = kept ?? { file: null, entity: '', predecessor: null };
  const { draft } = flow;
  const held = scope.lists
    ? { entity: draft.entity, corrects: draft.predecessor?.listId ?? null }
    : { entity: own.entity, corrects: own.predecessor };
  // Without an entity there is nothing a file could be chosen for.
  if (!held.entity || held.entity !== entity || held.corrects !== corrects) {
    const note = EXPLAINED.has(flow.note) ? flow.note : 'fileNotTaken';
    const refused: State = { ...state, flow: { ...flow, draft: { ...draft, file: null }, note } };
    return scope.lists ? refused : { ...refused, kept: kept && { ...kept, file: null } };
  }
  if (scope.lists) return editDraft(state, chosen => ({ ...chosen, file }));
  return { ...state, kept: { ...own, file } };
}

export function reduce(state: State, event: Event): State {
  if (!permits(state, event)) return state;
  switch (event.type) {
    case 'listed':
      return onListed(state, event.id, event.answer);
    case 'answered':
      return onAnswered(state, event.id, event.answer);
    case 'interrupted':
      return rules.interrupted(state, event.id, event.unsent);
    case 'ended':
      return rules.end(state);
    case 'retry':
      return startRead(state, pagesOf(state), true);
    case 'page':
      return collapse(state, { pages: event.page });
    case 'chooseFile':
      return chooseFile(state, event);
    case 'chooseEntity':
      // Only an entity of the fresh history can be chosen.
      return state.scope.lists?.entities.some(({ id }) => id === event.entity)
        ? reselected(state, () => ({ entity: event.entity, predecessor: null }))
        : state;
    case 'cancelCorrection':
      return reselected(state, draft => ({ entity: draft.entity, predecessor: null }));
    case 'correct':
      return correct(state, event.listId);
    case 'check':
      return check(state, event);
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
