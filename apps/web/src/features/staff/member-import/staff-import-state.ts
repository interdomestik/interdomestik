import type { FailureCode } from '@/components/membership/member-import-answers';
import type { Sealed } from '@/components/membership/member-import-sealed';
import type { Statuses } from '@/components/membership/member-import-status';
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

// State, events and derived views of the staff import screen. No React and no request here.

/** Why a card differs from what its state alone would say. */
export type Note =
  | Exclude<FailureCode, 'lost'>
  | 'failed'
  | 'noFile'
  | 'answerRefused'
  | 'correctionUsed'
  | 'correctionUnconfirmed'
  | 'entityGone'
  | 'openDropped'
  /** The renewed proof of an unresolved attempt expired. */
  | 'renewalEnded'
  /** A check or its result ended with a return, a page change or a refusal. The file stays. */
  | 'checkCleared'
  | 'sessionChanged';

export type Draft = Omit<Source, 'file'> & Readonly<{ file: File | null }>;
/** What the person confirms: a checked file, or the original request as its renewal returned it. */
export type Checked = Named & Pick<Eligible, 'groups'>;
/** A submission that was sent and that nobody has confirmed. Its content is sealed. */
export type Open = Readonly<{
  sent: Sealed<Original>;
  /** The last request that sent it. Its answer may come after a collapse. */
  write: number;
}>;
export type Attempt = Open &
  Readonly<{
    /** What the last check or renewal of this epoch says about it. */
    shown: Checked | null;
    /** Its outcome was checked in this epoch, after the last dispatch. Only then it is renewed. */
    checked: boolean;
  }>;
export type Proof = Readonly<{ token: string; expiresAt: number }>;
/**
 * All that a collapse keeps: the person's own selection, or the open submission. A returned list is
 * kept by its id alone, because closing the file dialog is itself a return. It is used only when the
 * fresh history shows that list as correctable.
 */
export type Kept =
  Readonly<{ file: File | null; entity: string; predecessor: string | null }> | Open;

export type Flow =
  | Readonly<{ at: 'choose'; draft: Draft; note: Note | null }>
  | Readonly<{ at: 'blocked'; source: Source; preview: FormatPreview; note: Note | null }>
  /** A checked file. Nothing was sent. */
  | Readonly<{ at: 'checked'; source: Source; ready: Eligible }>
  /** Only a receipt, or the same content under another key, ends it. */
  | Readonly<{
      at: 'attempt';
      attempt: Attempt;
      proof: Proof | null;
      note: Note | null;
      /** Format errors of a renewal that cannot replace an unresolved attempt. */
      preview: FormatPreview | null;
    }>
  /** Holds ids only: statuses are read from the shared map. */
  | Readonly<{ at: 'done'; kind: 'recorded' | 'existing'; listIds: readonly string[] }>;

export type ImportRequest = Readonly<{ id: number }> &
  (
    | Readonly<{ kind: 'check'; source: Source }>
    | Readonly<{
        kind: 'submit';
        sent: Sealed<Original>;
        proof: string;
        /** The selection of a first submission: it stays when nothing was recorded for certain. */
        first: Source | null;
      }>
    | Readonly<{ kind: 'outcome' | 'renew'; sent: Sealed<Original> }>
  );
export type HistoryRead = Readonly<{ id: number; page: number; retried: boolean }>;

export type State = Readonly<{
  /**
   * Rises with every collapse: after focus or resume, a page change, a definite refusal and another
   * viewer. Only answers to requests of this epoch are shown.
   */
  epochNo: number;
  /** The viewer tag. Only a history answer sets it, and `kept` belongs to it. */
  viewer: string | null;
  /** Set by a collapse, until the history of the new epoch answers. */
  kept: Kept | null;
  scope: Readonly<{
    read: 'loading' | 'ready' | 'refreshing' | 'failed' | 'refused';
    page: number;
    list: StaffImports | null;
  }>;
  statuses: Statuses;
  flow: Flow;
  /** The one read and the one request whose answers count. The hook sends them. */
  reading: HistoryRead | null;
  request: ImportRequest | null;
  sequence: number;
  /** Rises when the user's own action needs a new focus target. */
  focus: Readonly<{ id: number; to: 'card' | 'file' | 'retry' }>;
  /** Rises when the session changed, so the shell is read again too. */
  sessions: number;
}>;

export type Event =
  | Readonly<{ type: 'listed'; id: number; answer: ListAnswer }>
  | Readonly<{ type: 'answered'; id: number; answer: ImportAnswer; copy?: File }>
  | Readonly<{ type: 'resume' | 'retry' }>
  | Readonly<{ type: 'page'; page: number }>
  /** `viewer`: whose form the file dialog was opened from. It can close in another session. */
  | Readonly<{ type: 'chooseFile'; file: File | null; viewer: string | null }>
  | Readonly<{ type: 'chooseEntity'; entity: string }>
  | Readonly<{ type: 'correct'; listId: string }>
  | Readonly<{ type: 'cancelCorrection' | 'check' | 'outcome' | 'renew' }>
  | Readonly<{ type: 'submit'; verified: boolean }>
  | Readonly<{ type: 'leave'; confirmed: boolean }>
  | Readonly<{ type: 'expired'; token: string }>;

export const emptyFlow = (note: Note | null = null): Flow => ({
  at: 'choose',
  draft: { file: null, entity: '', predecessor: null },
  note,
});

export const initialState: State = {
  epochNo: 0,
  viewer: null,
  kept: null,
  scope: { read: 'loading', page: 1, list: null },
  statuses: new Map(),
  flow: emptyFlow(),
  reading: { id: 1, page: 1, retried: false },
  request: null,
  sequence: 1,
  focus: { id: 0, to: 'card' },
  sessions: 0,
};

export const focusOn = (state: State, to: State['focus']['to']): State => ({
  ...state,
  focus: { id: state.focus.id + 1, to },
});

type Unsent<T> = T extends unknown ? Omit<T, 'id'> : never;
/** Makes this the one request whose answer counts. */
export function send(state: State, request: Unsent<ImportRequest>): State {
  const id = state.sequence + 1;
  return { ...state, sequence: id, request: { ...request, id } };
}

/** Sends an open submission, for the first time or again. Its outcome is unknown from here on. */
export function sendSubmission(
  state: State,
  { sent, shown }: Pick<Attempt, 'sent' | 'shown'>,
  proof: string,
  first: Source | null
): State {
  const next = send(state, { kind: 'submit', sent, proof, first });
  const attempt = { sent, shown, write: next.sequence, checked: false };
  return { ...next, flow: { at: 'attempt', attempt, proof: null, note: null, preview: null } };
}

/** Starts the newest history read. Every earlier one stops counting. */
export function startRead(state: State, page: number, retried = false): State {
  const id = state.sequence + 1;
  const read = state.scope.list ? 'refreshing' : 'loading';
  const scope = { ...state.scope, read } as const;
  return { ...state, sequence: id, reading: { id, page, retried }, scope };
}
export const pageOf = (state: State): number => state.reading?.page ?? state.scope.page;

/** The selection behind a card. A result and an open submission have none. */
export function draftOf({ flow }: State): Draft | null {
  if (flow.at === 'choose') return flow.draft;
  return flow.at === 'blocked' || flow.at === 'checked' ? flow.source : null;
}

function keptOf(state: State): Kept | null {
  const { flow, scope, kept } = state;
  if (!scope.list) return kept;
  if (flow.at === 'attempt') return { sent: flow.attempt.sent, write: flow.attempt.write };
  const draft = draftOf(state);
  if (!draft) return null;
  const { file, entity, predecessor } = draft;
  return { file, entity, predecessor: predecessor?.listId ?? null };
}

/** What a return or a page change ended, else the reason for the read that it interrupts. */
function noteOf({ flow, scope, request }: State): Note | null {
  if (!scope.list) return flow.at === 'choose' ? flow.note : null;
  const checked = flow.at === 'checked' || flow.at === 'blocked' || request?.kind === 'check';
  return checked ? 'checkCleared' : null;
}

/** Forgets all content, also what is in flight, and reads the history again. */
export function collapse(
  state: State,
  {
    page = pageOf(state),
    note = noteOf(state),
    kept = keptOf(state),
  }: Partial<Readonly<{ page: number; note: Note | null; kept: Kept | null }>> = {}
): State {
  const { epochNo, viewer, sequence, focus, sessions } = state;
  const scope = { ...initialState.scope, page };
  const empty = { ...initialState, viewer, sequence, focus, sessions, scope };
  return startRead({ ...empty, epochNo: epochNo + 1, kept, flow: emptyFlow(note) }, page);
}

/** Another session: nothing is kept for it, and the shell is read again too. */
export const forgetSession = (state: State): State => ({
  ...focusOn(collapse(state, { page: 1, note: 'sessionChanged', kept: null }), 'card'),
  viewer: null,
  sessions: state.sessions + 1,
});

/** The chosen entity, or the only one there is. */
export function chosenEntity({ scope, flow }: State): string {
  const entities = scope.list?.entities ?? [];
  const chosen = flow.at === 'choose' ? flow.draft.entity : '';
  return chosen || (entities.length === 1 ? entities[0].id : '');
}

/** The current status of a shown list, whichever answer brought it. */
export const statusOf = (state: State, listId: string): string => state.statuses.get(listId) ?? '';

export const canCorrect = (state: State, item: StaffSubmission): boolean =>
  item.correctable &&
  statusOf(state, item.listId) === 'rejected' &&
  state.flow.at !== 'attempt' &&
  isIdle(state);

export const isIdle = (state: State): boolean => state.request === null;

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
  const { scope, request, flow } = state;
  if (!scope.list) {
    if (scope.read === 'refused') return 'refused';
    return scope.read === 'failed' ? 'error' : 'loading';
  }
  if (scope.list.entities.length === 0) return 'noAssignment';
  if (request) return 'busy';
  if (flow.at === 'checked') return 'confirm';
  if (flow.at !== 'attempt') return flow.at;
  return flow.proof ? 'reconfirm' : 'open';
}
