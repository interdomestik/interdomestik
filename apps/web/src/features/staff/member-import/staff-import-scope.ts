import type { ListAnswer } from './staff-import-contract';
import {
  draftOf,
  emptyFlow,
  focusOn,
  reselect,
  rules,
  soleEntity,
  type Draft,
  type Kept,
  type Note,
  type State,
} from './staff-import-state';

// What a history answer does to the screen. Rule (a) for the cards of the staff import: after a
// fresh history a card stays only as that history shows it. Everything else goes.

/**
 * A return that ended a check puts its note above the form. When that card is there it is shown
 * from its start, as after an action of the person, so that a phone still shows the check button.
 */
function allow(state: State, kept: Kept | null): State {
  const card = allowed(state, kept);
  const cleared = card.flow.at === 'choose' && card.flow.note === 'checkCleared';
  return kept && cleared ? focusOn(card, 'card') : card;
}

const listedIn = (lists: State['scope']['lists'], listId: string) =>
  lists?.submissions.find(shown => shown.listId === listId);

function allowed(state: State, kept: Kept | null): State {
  const { flow, scope } = state;
  // The only assignment is the entity of the form from here on: this answer sets it.
  const sole = soleEntity(scope.lists);
  const blank = (note: Note | null): State => ({
    ...state,
    flow: emptyFlow(note, sole),
    request: null,
  });
  if (!scope.lists?.entities.length) return blank(null);
  if (flow.at === 'done') {
    // The history is the actor's own under live assignments: a result it does not show is not shown.
    const shown = flow.listIds.every(listId => listedIn(scope.lists, listId));
    return shown ? state : blank('resultCleared');
  }
  // The person's own selection: the one a collapse kept, or the one on the card.
  const draft = kept ? { file: kept.file, entity: kept.entity, predecessor: null } : draftOf(state);
  if (!draft) return state;
  const { entities } = scope.lists;
  if (draft.entity && !entities.some(({ id }) => id === draft.entity)) return blank('entityGone');
  return selected(state, kept, draft);
}

/** The selection, as far as the fresh history still allows it, with the card that belongs to it. */
function selected(state: State, kept: Kept | null, draft: Draft): State {
  const { flow, scope } = state;
  const corrected = kept ? kept.predecessor : (draft.predecessor?.listId ?? null);
  const returned = corrected ? listedIn(scope.lists, corrected) : null;
  if (corrected && !returned?.correctable) {
    // The returned list was replaced, or this page does not say so. The correction goes, and with
    // it the file that was chosen for it and a check of it: neither becomes a new list by itself.
    const ended = returned ? 'correctionUsed' : 'correctionUnconfirmed';
    const cleared = { file: null, entity: draft.entity, predecessor: null };
    return { ...state, flow: { at: 'choose', draft: cleared, note: ended }, request: null };
  }
  // Format errors stand on the list they were found with.
  if (!kept && flow.at === 'blocked') return state;
  // No history allows a request to confirm: a checked file is checked again. The file stays.
  const note = flow.at === 'choose' ? flow.note : null;
  const again = !kept && flow.at === 'checked' ? 'checkCleared' : note;
  // The same selection with the fresh returned list; or the only assignment, where none was set.
  const held = { ...draft, predecessor: returned ?? null };
  const to = { entity: draft.entity || soleEntity(scope.lists), predecessor: held.predecessor };
  return { ...state, flow: reselect(held, to, again) };
}

export const onListed = (state: State, id: number, answer: ListAnswer): State =>
  rules.listed(state, id, answer, {
    facts: lists => lists.submissions,
    assigned: lists => lists.entities.length > 0,
    allow,
    // No history says what became of a submission: its lists are not known before its receipt.
    settled: () => null,
  });
