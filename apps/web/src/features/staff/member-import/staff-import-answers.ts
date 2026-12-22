import { isDefinite, type FailureCode } from '@/components/membership/member-import-answers';
import type { ImportAnswer, Source } from './staff-import-contract';
import {
  collapse,
  emptyFlow,
  soleEntity,
  focusOn,
  rules,
  startRead,
  type Note,
  type State,
} from './staff-import-state';

// What the answer to a request does. Only the staff import's own answers are decided here; an
// unresolved submission is kept and ended by `member-import-rules`.

/** A receipt, or the same content under another key. Its page shows it too, so it is read again. */
function result(state: State, answer: ImportAnswer): State | null {
  if (answer.status !== 'found') return null;
  const listIds = answer.lists.map(item => item.listId);
  return focusOn(
    startRead({ ...state, flow: { at: 'done', kind: answer.kind, listIds } }, 1),
    'card'
  );
}

/** Nothing was recorded for certain. Back to the selection, without the facts it was checked with. */
function chooseAgain(
  state: State,
  { file, entity, predecessor }: Source,
  code: FailureCode
): State {
  const note: Note = code === 'lost' ? 'failed' : code;
  // After a refusal of the content the corrected file must be chosen again.
  const kept = code === 'conflict' || code === 'invalid' ? null : file;
  // The history may have been read meanwhile: only an entity that it still lists is chosen again.
  // and a correction only for a list that it still shows as correctable.
  const lists = state.scope.lists;
  const gone = lists !== null && !lists.entities.some(({ id }) => id === entity);
  const returned = lists?.submissions.find(shown => shown.listId === predecessor?.listId);
  const ended = lists !== null && predecessor !== null && !returned?.correctable;
  const draft = { file: ended ? null : kept, entity, predecessor: ended ? null : predecessor };
  const form = gone ? emptyFlow(note, soleEntity(lists)) : { at: 'choose' as const, draft, note };
  const chosen: State = { ...state, flow: form };
  return isDefinite(code) ? collapse(chosen, { note }) : chosen;
}

function afterCheck(state: State, source: Source, answer: ImportAnswer): State {
  switch (answer.status) {
    case 'found':
      return result(state, answer) ?? state;
    case 'format':
      return { ...state, flow: { at: 'blocked', source, preview: answer.preview, note: null } };
    case 'eligible':
      return { ...state, flow: { at: 'checked', source, ready: answer.ready } };
    default:
      return chooseAgain(state, source, answer.status === 'failed' ? answer.code : 'lost');
  }
}

export const onAnswered = (state: State, id: number, answer: ImportAnswer, copy?: File): State =>
  rules.answered(state, id, answer, {
    facts: told => (told.status === 'found' ? told.lists : []),
    result,
    unsent: chooseAgain,
    // The name of the file and its groups come back only with the answer of their own renewal.
    renewed: told =>
      told.status === 'eligible' && told.original
        ? {
            shown: { ...told.original, groups: told.ready.groups },
            proof: { token: told.ready.proof, expiresAt: told.ready.expiresAt },
          }
        : null,
    why: told => (told.status === 'format' ? told.preview : null),
    // The file stays and is checked again by the person.
    overtaken: idle => {
      const { flow } = idle;
      const cleared = flow.at === 'choose' ? { ...flow, note: 'checkCleared' as const } : flow;
      return focusOn({ ...idle, flow: cleared }, 'card');
    },
    own: (idle, { source }) =>
      focusOn(afterCheck(idle, { ...source, file: copy ?? source.file }, answer), 'card'),
  });
