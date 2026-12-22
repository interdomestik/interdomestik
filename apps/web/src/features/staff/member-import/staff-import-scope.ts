import { isDefinite } from '@/components/membership/member-import-answers';
import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ListAnswer, StaffImports } from './staff-import-contract';
import {
  collapse,
  draftOf,
  emptyFlow,
  focusOn,
  forgetSession,
  type Kept,
  type Note,
  type State,
} from './staff-import-state';

// What a history answer does to the screen: whose session it is, which statuses moved, and what the
// person returns to.

/** What the person returns to: the own selection, or the open submission without its content. */
function reopen(state: State, kept: Kept, note: Note | null): State {
  if ('sent' in kept) {
    const attempt = { ...kept, shown: null, checked: false };
    return { ...state, flow: { at: 'attempt', attempt, proof: null, note, preview: null } };
  }
  const { file, entity } = kept;
  return { ...state, flow: { at: 'choose', draft: { file, entity, predecessor: null }, note } };
}

/** `corrected` is the returned list that the selection replaces. Only this history confirms it. */
function resolve(state: State, corrected: string | null, imports: StaffImports): State {
  const { entities, submissions } = imports;
  const drop = (note: Note | null): State => ({ ...state, flow: emptyFlow(note), request: null });
  if (entities.length === 0) return drop(state.flow.at === 'attempt' ? 'openDropped' : null);
  const draft = draftOf(state);
  if (draft?.entity && !entities.some(({ id }) => id === draft.entity)) return drop('entityGone');
  if (!draft || !corrected) return state;
  const listed = submissions.find(shown => shown.listId === corrected);
  const predecessor = listed?.correctable ? listed : null;
  // A check stands on the list it was made with; a selection takes the fresh one.
  if (predecessor && state.flow.at !== 'choose') return state;
  // The returned list was replaced, or this page does not say so. A check of it ends too.
  const ended = listed ? 'correctionUsed' : 'correctionUnconfirmed';
  const kept = state.flow.at === 'choose' ? state.flow.note : null;
  const note = predecessor ? kept : ended;
  const request = predecessor ? state.request : null;
  return { ...state, flow: { at: 'choose', draft: { ...draft, predecessor }, note }, request };
}

export function onListed(state: State, id: number, answer: ListAnswer): State {
  const { reading, kept, flow } = state;
  if (reading?.id !== id) return state;
  const { page, retried } = reading;

  if (answer.status === 'failed') {
    const refused = answer.code === 'refused';
    // A definite refusal also ends what is shown. Without any access only an open submission is kept,
    // sealed: the same session still has to ask for its outcome before anything is sent again.
    const left = isDefinite(answer.code) ? collapse(state) : state;
    const open = left.kept && 'sent' in left.kept ? left.kept : null;
    const failed: State = {
      ...left,
      kept: refused ? open : left.kept,
      reading: null,
      scope: { ...left.scope, read: refused ? 'refused' : 'failed' },
    };
    return retried ? focusOn(failed, 'retry') : failed;
  }

  const { imports, viewer } = answer;
  // The earlier session chose this page; the new one reads its own first page.
  if (state.viewer !== null && state.viewer !== viewer) return forgetSession(state);
  const listed: State = {
    ...state,
    viewer,
    kept: null,
    reading: null,
    statuses: mergeStatuses(state.statuses, imports.submissions, 'history'),
    scope: { read: 'ready', page, list: imports },
  };
  const back = kept ? reopen(listed, kept, flow.at === 'choose' ? flow.note : null) : listed;
  const own = kept && 'file' in kept ? kept.predecessor : draftOf(listed)?.predecessor?.listId;
  const next = resolve(back, own ?? null, imports);
  return retried ? focusOn(next, 'card') : next;
}
