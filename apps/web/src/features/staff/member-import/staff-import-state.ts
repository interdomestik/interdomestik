import type { FailureCode } from '@/components/membership/member-import-answers';
import type { Statuses } from '@/components/membership/member-import-status';
import type {
  Eligible,
  FormatPreview,
  ImportAnswer,
  ListAnswer,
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
  /** The renewed proof of an unresolved attempt expired or was not confirmed after a resume. */
  | 'renewalEnded'
  | 'resultCleared'
  | 'sessionChanged';

export type Draft = Omit<Source, 'file'> & Readonly<{ file: File | null }>;
export type Attempt = Original &
  Readonly<{
    groups: Eligible['groups'];
    /** A submission was sent and nobody has confirmed its effect. Only evidence clears this. */
    unresolved: boolean;
    /** The outcome was checked at least once without a result, so renewal is offered. */
    asked: boolean;
  }>;
export type Proof = Readonly<{ token: string; expiresAt: number }>;

export type Flow =
  | Readonly<{ at: 'choose'; draft: Draft; note: Note | null }>
  /** Reachable only while nothing is unresolved. */
  | Readonly<{ at: 'blocked'; source: Source; preview: FormatPreview; note: Note | null }>
  | Readonly<{
      at: 'attempt';
      attempt: Attempt;
      proof: Proof | null;
      note: Note | null;
      /** Format errors of a renewal that cannot replace an unresolved attempt. */
      preview: FormatPreview | null;
    }>
  /** Holds ids only: statuses are read from the shared map. */
  | Readonly<{ at: 'done'; kind: 'recorded'; listIds: readonly string[]; origin: Original }>
  | Readonly<{ at: 'done'; kind: 'existing'; listIds: readonly string[]; origin: Source }>;
export type Shown = Exclude<Flow, { at: 'choose' }>;

export type ImportRequest = Readonly<{ id: number }> &
  (
    | Readonly<{ kind: 'check'; source: Source }>
    | Readonly<{
        kind: 'submit';
        original: Attempt;
        proof: string;
        wasUnresolved: boolean;
        /** A resume came before its answer, so that answer needs a newer scope to be shown. */
        carried?: true;
      }>
    | Readonly<{ kind: 'outcome' | 'renew'; original: Attempt }>
    /** Asks the server for a card that the fresh history cannot confirm. */
    | Readonly<{ kind: 'verify'; shown: Shown }>
  );
export type HistoryRead = Readonly<{
  id: number;
  page: number;
  retried: boolean;
  /** A resume stopped a file check. It starts again if the fresh history confirms its selection. */
  recheck: boolean;
}>;

export type State = Readonly<{
  /** The viewer tag. Only a history answer sets it. */
  epoch: string | null;
  scope: Readonly<{
    read: 'loading' | 'ready' | 'refreshing' | 'failed' | 'refused';
    page: number;
    list: StaffImports | null;
    /** After focus or resume: nothing earlier is shown until a fresh answer confirms it. */
    concealed: boolean;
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
  | Readonly<{ type: 'chooseFile'; file: File | null }>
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
  epoch: null,
  scope: { read: 'loading', page: 1, list: null, concealed: false },
  statuses: new Map(),
  flow: emptyFlow(),
  reading: { id: 1, page: 1, retried: false, recheck: false },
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

/** Starts the newest history read. Every earlier one stops counting. */
export function startRead(
  state: State,
  page: number,
  { conceal = false, retried = false, recheck = false } = {}
): State {
  const id = state.sequence + 1;
  const { list, concealed } = state.scope;
  return {
    ...state,
    sequence: id,
    reading: { id, page, retried, recheck },
    scope: {
      ...state.scope,
      read: list ? 'refreshing' : 'loading',
      concealed: list !== null && (concealed || conceal),
    },
  };
}

/** Forgets everything of the earlier session: attempt, file, result, statuses, pending answers. */
export const forgetSession = (state: State): State => ({
  ...focusOn(state, 'card'),
  epoch: null,
  statuses: new Map(),
  flow: emptyFlow('sessionChanged'),
  request: null,
  scope: { read: 'loading', page: 1, list: null, concealed: false },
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

export const isIdle = (state: State): boolean => state.request === null && !state.scope.concealed;

/** The card stays hidden until the fresh history, or its own check at the server, confirms it. */
export const isCardConcealed = (state: State): boolean =>
  state.scope.concealed || state.request?.kind === 'verify';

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
  | 'expired'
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
  if (request && request.kind !== 'verify') return 'busy';
  if (flow.at !== 'attempt') return flow.at;
  if (flow.attempt.unresolved) return flow.proof ? 'reconfirm' : 'open';
  return flow.proof ? 'confirm' : 'expired';
}
