import { isDefinite } from './member-import-answers';
import type {
  Answers,
  Core,
  Listed,
  Owed,
  Parts,
  Reads,
  Recovery,
  Screen,
} from './member-import-rules-types';
import { mergeStatuses } from './member-import-status';

export type { Core, Listed, Owed, Parts, Permit } from './member-import-rules-types';

// The two rules of both import screens, each written once. Every answer of either screen passes
// through `listed` or `answered`, and only this module writes the owed write of a state.
//
// (a) What stays on the screen after a fresh list answer is what that answer allows again. The card
//     is rebuilt by the screen's `allow` from nothing but the person's own selection and the fresh
//     lists; what answers said of an owed write goes with every list answer.
// (b) A write without a known outcome is owed a check, for the same person and through any loss of
//     access, until an outcome, an explicit Leave or another session. Nothing else ends it, and
//     nothing else is sent meanwhile.

/** While a write is owed its outcome, the person can only check it, renew it, repeat it or leave. */
const FREE = new Set([
  ...['listed', 'answered', 'resume', 'retry', 'page', 'expired'],
  ...['outcome', 'renew', 'reconfirm', 'submit', 'leave'],
]);
export const permits = (state: Readonly<{ owed: unknown }>, event: Readonly<{ type: string }>) =>
  state.owed === null || FREE.has(event.type);

export function rulesOf<P extends Parts>(screen: Screen<P>) {
  type State = Core<P>;
  type Request = NonNullable<State['request']>;
  const { first, blank, notes } = screen;
  const isRecovery = (request: Request): request is Request & Recovery<P> =>
    request.kind === 'write' || request.kind === 'outcome' || request.kind === 'renew';

  const initial: State = {
    epochNo: 0,
    viewer: null,
    kept: null,
    owed: null,
    listNo: 0,
    scope: { read: 'loading', pages: first, lists: null },
    statuses: new Map(),
    flow: blank(null),
    reading: { id: 1, pages: first, retried: false },
    request: null,
    sequence: 1,
    focus: { id: 0, to: 'card' },
    sessions: 0,
  };
  const focusOn = (state: State, to: State['focus']['to']): State => ({
    ...state,
    focus: { id: state.focus.id + 1, to },
  });
  const pagesOf = (state: State): P['pages'] => state.reading?.pages ?? state.scope.pages;
  const isIdle = (state: State): boolean => state.request === null;
  const canSend = (state: State): boolean => isIdle(state) && state.scope.read === 'ready';

  /** Starts the newest list read. Every earlier one stops counting. */
  function startRead(state: State, pages = pagesOf(state), retried = false): State {
    const id = state.sequence + 1;
    const read = state.scope.lists ? 'refreshing' : 'loading';
    const scope = { ...state.scope, read } as const;
    return { ...state, sequence: id, reading: { id, pages, retried }, scope };
  }

  /** Makes this the one request whose answer counts. (b) Beside an owed write nothing is sent. */
  function send(state: State, request: P['request']): State {
    if (state.owed) return state;
    const id = state.sequence + 1;
    return { ...state, sequence: id, request: { ...request, id, after: state.listNo } };
  }

  function dispatch(
    state: State,
    { sent, about, shown }: Pick<Owed<P>, 'sent' | 'about' | 'shown'>,
    proof: string,
    from: P['first'] | null
  ): State {
    const id = state.sequence + 1;
    const owed = { sent, about, shown, write: id, proof: null, why: null, checked: false };
    return {
      ...state,
      sequence: id,
      request: { id, after: state.listNo, kind: 'write', sent, proof, first: from },
      owed: { ...owed, note: null },
      flow: blank(null),
    };
  }
  /** (b) begins: a first write is sent. From here on only evidence says that it had no effect. */
  const write = (
    state: State,
    original: Pick<Owed<P>, 'sent' | 'about' | 'shown'>,
    proof: string,
    from: P['first']
  ): State => (state.owed ? state : dispatch(state, original, proof, from));
  /** The same request once more, with its renewed proof and a new confirmation. */
  const again = (state: State): State =>
    state.owed?.proof && canSend(state)
      ? dispatch(focusOn(state, 'card'), state.owed, state.owed.proof.token, null)
      : state;

  /** Asks what became of the owed write, or after one such check for a new proof of it. */
  function ask(state: State, kind: 'outcome' | 'renew'): State {
    const { owed, scope, sequence, listNo } = state;
    if (!owed || !scope.lists || !isIdle(state)) return state;
    if (kind === 'renew' && (owed.proof || !owed.checked)) return state;
    const request = { id: sequence + 1, after: listNo, kind, sent: owed.sent };
    return focusOn({ ...state, sequence: request.id, request }, 'card');
  }

  /**
   * Forgets all content, also what is in flight, and reads the lists again. (b) An owed write stays,
   * without anything an answer said of it.
   */
  function collapse(
    state: State,
    to: Partial<Readonly<{ pages: P['pages']; note: P['note'] | null; kept: P['own'] | null }>> = {}
  ): State {
    const card = screen.keep(state);
    // A second collapse interrupts the read of the first: its reason is still to be told.
    const interrupted = state.scope.lists ? null : (state.owed?.note ?? null);
    const told = state.owed ? interrupted : card.note;
    const { pages = pagesOf(state), note = told, kept = card.own } = to;
    const owed = state.owed && {
      ...state.owed,
      shown: null,
      proof: null,
      why: null,
      checked: false,
      note,
    };
    const empty: State = {
      ...state,
      epochNo: state.epochNo + 1,
      kept: owed ? null : kept,
      owed,
      scope: { read: 'loading', pages, lists: null },
      statuses: new Map(),
      flow: blank(owed ? null : note),
      reading: null,
      request: null,
    };
    return startRead(empty, pages);
  }

  /** (b) ends: another session. Nothing is kept for it, and the shell is read again too. */
  const forget = (state: State): State => ({
    ...focusOn(
      collapse({ ...state, owed: null }, { pages: first, note: notes.sessionChanged, kept: null }),
      'card'
    ),
    viewer: null,
    sessions: state.sessions + 1,
  });

  /** (b) ends: the person leaves it, after the warning. If it was recorded, the first page shows it. */
  const abandon = (state: State, confirmed: boolean): State =>
    state.owed && confirmed && state.scope.lists && isIdle(state)
      ? startRead(focusOn({ ...state, owed: null, flow: blank(null) }, 'card'), first)
      : state;

  /** The renewed proof of an owed write expired. */
  const expired = (state: State, token: string): State =>
    state.owed?.proof?.token === token
      ? { ...state, owed: { ...state.owed, proof: null, note: notes.renewalEnded } }
      : state;

  function listed(state: State, id: number, answer: Listed<P['lists']>, reads: Reads<P>): State {
    const { reading, kept, owed } = state;
    if (reading?.id !== id) return state;
    const { pages, retried } = reading;
    if (answer.status === 'failed') {
      const refused = answer.code === 'refused';
      // A definite refusal also ends what is shown, and without any access the selection goes too.
      // (b) An owed write stays: the same session still has to ask for its outcome.
      const left = isDefinite(answer.code) ? collapse(state) : state;
      const failed: State = {
        ...left,
        kept: refused ? null : left.kept,
        reading: null,
        scope: { ...left.scope, read: refused ? 'refused' : 'failed' },
      };
      return retried ? focusOn(failed, 'retry') : failed;
    }
    // The earlier session chose these pages; the new one reads its own first ones.
    if (state.viewer !== null && state.viewer !== answer.viewer) return forget(state);
    const { lists, viewer } = answer;
    const fresh: State = {
      ...state,
      viewer,
      kept: null,
      reading: null,
      listNo: state.listNo + 1,
      statuses: mergeStatuses(state.statuses, reads.facts(lists), 'history'),
      scope: { read: 'ready', pages, lists },
    };
    const next = owed ? underLists(fresh, owed, reads) : reads.allow(fresh, kept);
    return retried ? focusOn(next, 'card') : next;
  }

  /** An owed write under fresh lists. `reads.allow` is the same passage for every other card. */
  function underLists(fresh: State, owed: Owed<P>, reads: Reads<P>): State {
    const done = reads.settled(fresh, owed);
    // (b) ends: the lists show its terminal state, whoever decided.
    if (done) return { ...fresh, owed: null, flow: done, request: null };
    // (a) No list answer allows the original request again. (b) Without an assignment it stays owed.
    let note = owed.note === notes.openDropped ? null : owed.note;
    if (fresh.scope.lists && !reads.assigned(fresh.scope.lists)) note = notes.openDropped;
    else if (owed.proof) note = notes.renewalEnded;
    return {
      ...fresh,
      flow: blank(null),
      owed: { ...owed, shown: null, proof: null, why: null, note },
    };
  }

  /** An owed write after the answer to its dispatch, outcome check or renewal. */
  function recovered(
    state: State,
    owed: Owed<P>,
    request: Recovery<P>,
    answer: P['answer'],
    answers: Answers<P>,
    current: boolean
  ): State {
    // (b) ends: an outcome. That is a result, or the certain refusal of a first write.
    const ended: State = { ...state, owed: null };
    const result = answers.result(ended, answer, owed);
    // (a) An overtaken answer still says that it ended, but shows nothing: the lists are read.
    if (result && !current) {
      return startRead(focusOn({ ...ended, flow: blank(notes.resultCleared) }, 'card'), first);
    }
    if (result) return result;
    const code = answer.status === 'failed' ? (answer.code ?? 'lost') : null;
    if (request.kind === 'write' && request.first !== null && code && code !== 'lost') {
      return answers.unsent(ended, request.first, code);
    }
    // No refusal, expiry or new proof settles it. A definite refusal also ends what is shown.
    if (code && isDefinite(code)) return collapse(state, { note: notes.answerRefused });
    // (a) Overtaken: no check counts and no renewal is given. It is asked for again.
    if (!current) {
      const note = request.kind === 'renew' ? notes.renewalEnded : owed.note;
      return { ...state, owed: { ...owed, proof: null, why: null, note } };
    }
    const renewed = request.kind === 'renew' ? answers.renewed(answer) : null;
    if (renewed) return { ...state, owed: { ...owed, ...renewed, why: null, note: null } };
    const asked = request.kind === 'outcome';
    return {
      ...state,
      owed: {
        ...owed,
        // No answer is no check, so it permits no renewal.
        checked: owed.checked || (asked && answer.status === 'unknown'),
        // An outcome check changes no permission: a proof that has not expired stays usable.
        proof: asked ? owed.proof : null,
        why: answers.why?.(answer) ?? null,
        note: code && code !== 'lost' ? notes.answerRefused : null,
      },
    };
  }

  function answered(state: State, id: number, answer: P['answer'], answers: Answers<P>): State {
    const { request, owed } = state;
    if (request?.id !== id) {
      // The late answer of a write that an earlier epoch sent. Only that it came is used: the lists
      // are read again, and (a) takes what was renewed meanwhile.
      return owed?.write === id ? startRead(state) : state;
    }
    // Answered for another session than the one on the screen: its content is not used.
    const viewer = answer.status === 'failed' ? null : (answer.viewer ?? null);
    if (viewer !== null && viewer !== state.viewer) return forget(state);
    // (a) One rule for every kind of request: a list answer that came after it was sent is newer,
    // so what the request brings is not used. A failure brings nothing and is told as it is.
    const current = request.after === state.listNo || answer.status === 'failed';
    const facts = current ? answers.facts(answer) : [];
    const idle: State = {
      ...state,
      request: null,
      statuses: mergeStatuses(state.statuses, facts, 'answer'),
    };
    if (!isRecovery(request)) {
      return current ? answers.own(idle, request) : answers.overtaken(idle, request);
    }
    if (!owed) return focusOn(idle, 'card');
    return focusOn(recovered(idle, owed, request, answer, answers, current), 'card');
  }

  /** What the card shows before the screen's own cards: the state of the read, and an owed write. */
  function standing(state: State) {
    const { scope, owed, request } = state;
    if (!scope.lists) {
      if (scope.read === 'refused') return 'refused';
      return scope.read === 'failed' ? 'error' : 'loading';
    }
    if (!owed) return null;
    if (request) return 'busy';
    return owed.proof ? 'reconfirm' : 'open';
  }

  const acts = { startRead, send, write, again, ask, collapse, abandon, expired };
  return { initial, focusOn, pagesOf, isIdle, canSend, ...acts, listed, answered, standing };
}
