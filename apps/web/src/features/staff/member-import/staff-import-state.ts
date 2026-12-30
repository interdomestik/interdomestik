import type { FailureCode } from '@/components/membership/member-import-answers';
import {
  rulesOf,
  standingOf,
  type Core,
  type Owed as OwedOf,
  type Permit,
} from '@/components/membership/member-import-rules';
import type {
  Eligible,
  FormatPreview,
  ImportAnswer,
  ListAnswer,
  Named,
  Original,
  Source,
  StaffImports,
  StaffSubmission,
} from './staff-import-contract';

// State, events and derived views of the staff import screen. No React and no request here. What
// both import screens share, and the two rules every answer passes, is in `member-import-rules`.

/** Why a card differs from what its state alone would say. */
export type Note =
  | Exclude<FailureCode, 'lost'>
  | 'failed'
  | 'noFile'
  | 'answerRefused'
  | 'correctionUsed'
  | 'correctionUnconfirmed'
  | 'entityGone'
  /** A file came for another selection than the present one, and was not taken. */
  | 'fileNotTaken'
  /** The fresh history does not show the result that was on the screen. */
  | 'resultCleared'
  /** The assignment ended while a submission waits for its outcome. */
  | 'openDropped'
  /** The renewed proof of an unresolved submission expired, or a history answer came after it. */
  | 'renewalEnded'
  /** A check or its result ended with a return, a page change or a refusal. The file stays. */
  | 'checkCleared'
  | 'sessionChanged';

export type Draft = Omit<Source, 'file'> & Readonly<{ file: File | null }>;
/** What the person confirms: a checked file, or the original request as its renewal returned it. */
export type Checked = Named & Pick<Eligible, 'groups'>;
export type Proof = Permit;
/**
 * The person's own selection, all that a collapse keeps of a card. A returned list is kept by its id
 * alone, because closing the file dialog is itself a return. It is used only when the fresh history
 * shows that list as correctable.
 */
export type Kept = Readonly<{ file: File | null; entity: string; predecessor: string | null }>;

export type Flow =
  | Readonly<{ at: 'choose'; draft: Draft; note: Note | null }>
  | Readonly<{ at: 'blocked'; source: Source; preview: FormatPreview; note: Note | null }>
  /** A checked file. Nothing was sent. */
  | Readonly<{ at: 'checked'; source: Source; ready: Eligible }>
  /** Holds ids only: statuses are read from the shared map. */
  | Readonly<{ at: 'done'; kind: 'recorded' | 'existing'; listIds: readonly string[] }>;

type Parts = Readonly<{
  pages: number;
  lists: StaffImports;
  answer: ImportAnswer;
  flow: Flow;
  request: Readonly<{ kind: 'check'; source: Draft; of: File }>;
  own: Kept;
  original: Original;
  about: null;
  shown: Checked;
  /** Format errors of a renewal that cannot replace an unresolved submission. */
  why: FormatPreview;
  /** The selection of a first submission: it stays when nothing was recorded for certain. */
  first: Source;
  note: Note;
  focus: 'file';
}>;
/**
 * A submission that was sent and that nobody has confirmed. Only a receipt, or the same content
 * under another key, ends it.
 */
export type Owed = OwedOf<Parts>;
export type State = Core<Parts>;
export type ImportRequest = NonNullable<State['request']>;

export type Event =
  | Readonly<{ type: 'listed'; id: number; answer: ListAnswer }>
  | Readonly<{ type: 'answered'; id: number; answer: ImportAnswer }>
  | Readonly<{ type: 'interrupted'; id: number; unsent: boolean }>
  | Readonly<{ type: 'ended' | 'retry' }>
  | Readonly<{ type: 'page'; page: number }>
  /**
   * The file dialog reports to the field that opened it, also after that field was replaced. What it
   * was opened for is fixed at the opening and comes with the file: the session, the entity and the
   * returned list of a correction. Nothing of it is read when the file arrives.
   */
  | Readonly<{
      type: 'chooseFile';
      file: File | null;
      viewer: string | null;
      entity: string;
      corrects: string | null;
    }>
  | Readonly<{ type: 'chooseEntity'; entity: string }>
  | Readonly<{ type: 'correct'; listId: string }>
  | Readonly<{ type: 'cancelCorrection' | 'outcome' | 'renew' }>
  | Readonly<{ type: 'check'; of: File | null; copy: File | null }>
  | Readonly<{ type: 'submit'; verified: boolean }>
  | Readonly<{ type: 'leave'; confirmed: boolean }>
  | Readonly<{ type: 'expired'; token: string }>;

export const emptyFlow = (note: Note | null = null, entity = ''): Flow => ({
  at: 'choose',
  draft: { file: null, entity, predecessor: null },
  note,
});
/** The only assignment is the entity of every selection. A list answer sets it, nothing else. */
export const soleEntity = (lists: StaffImports | null): string =>
  lists?.entities.length === 1 ? lists.entities[0].id : '';

/**
 * The one way a selection changes, by the person or by a history. A file is held together with the
 * selection it was chosen for, the entity and the returned list. So another selection has no file,
 * and the card says that one was not taken, unless `note` already says what ended the selection.
 */
export function reselect(
  draft: Draft,
  to: Pick<Draft, 'entity' | 'predecessor'>,
  note: Note | null = null
): Extract<Flow, { at: 'choose' }> {
  const same = draft.entity === to.entity && draft.predecessor?.listId === to.predecessor?.listId;
  if (same) return { at: 'choose', draft: { ...draft, ...to }, note };
  const ended = draft.file ? ('fileNotTaken' as const) : null;
  return { at: 'choose', draft: { file: null, ...to }, note: note ?? ended };
}

/** The selection behind a card. A result has none. */
export function draftOf({ flow }: Pick<State, 'flow'>): Draft | null {
  if (flow.at === 'choose') return flow.draft;
  return flow.at === 'done' ? null : flow.source;
}

/** A collapse keeps the selection, and says that it ended a check or interrupted a read. */
function keep(state: State) {
  const { flow, scope, kept, request } = state;
  if (!scope.lists) return { own: kept, note: flow.at === 'choose' ? flow.note : null };
  const draft = draftOf(state);
  const checked = flow.at === 'checked' || flow.at === 'blocked' || request?.kind === 'check';
  const own = draft && {
    file: draft.file,
    entity: draft.entity,
    predecessor: draft.predecessor?.listId ?? null,
  };
  return { own, note: checked ? ('checkCleared' as const) : null };
}

export const rules = rulesOf<Parts>({
  first: 1,
  // A read that fails keeps the history, so the form keeps its only assignment too.
  blank: (note, lists) => emptyFlow(note, soleEntity(lists)),
  notes: {
    sessionChanged: 'sessionChanged',
    answerRefused: 'answerRefused',
    openDropped: 'openDropped',
    renewalEnded: 'renewalEnded',
    resultCleared: 'resultCleared',
  },
  keep,
});
export const { focusOn, pagesOf, isIdle, canSend, startRead, send, write, collapse } = rules;
export const initialState = rules.initial;

/** The current status of a shown list, whichever answer brought it. */
export const statusOf = (state: State, listId: string): string => state.statuses.get(listId) ?? '';

export const canCorrect = (state: State, item: StaffSubmission): boolean =>
  item.correctable &&
  statusOf(state, item.listId) === 'rejected' &&
  state.owed === null &&
  isIdle(state);

export type View =
  | 'loading'
  | 'error'
  | 'refused'
  | 'noAssignment'
  | 'busy'
  | 'choose'
  | 'blocked'
  | 'confirm'
  | 'reconfirm'
  | 'open'
  | 'done';

/** What the card shows. Copy follows this view, never the last answer alone. */
export function viewOf(state: State): View {
  const standing = standingOf(state);
  if (standing) return standing;
  const { scope, request, flow } = state;
  if (!scope.lists?.entities.length) return 'noAssignment';
  if (request) return 'busy';
  return flow.at === 'checked' ? 'confirm' : flow.at;
}
