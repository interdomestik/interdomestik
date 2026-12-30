import type { Core, Parts, Recovery } from './member-import-rules-types';

// What both import screens do to their list read and their focus. Nothing here knows an owed write.

export function readsOf<P extends Parts>() {
  type State = Core<P>;
  type Request = NonNullable<State['request']>;
  /** A screen before its first list answer. */
  const unread = (pages: P['pages'], flow: P['flow']): Omit<State, 'owed'> => ({
    epochNo: 0,
    viewer: null,
    kept: null,
    listNo: 0,
    scope: { read: 'loading', pages, lists: null },
    statuses: new Map(),
    flow,
    reading: { id: 1, pages, retried: false },
    request: null,
    sequence: 1,
    focus: { id: 0, to: 'card' },
    sessions: 0,
  });
  const isRecovery = (request: Request): request is Request & Recovery<P> =>
    request.kind === 'write' || request.kind === 'outcome' || request.kind === 'renew';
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
  return { unread, focusOn, pagesOf, isIdle, isRecovery, canSend, startRead };
}
