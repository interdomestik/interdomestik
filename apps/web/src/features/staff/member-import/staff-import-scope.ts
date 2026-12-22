import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ListAnswer, StaffSubmission } from './staff-import-contract';
import { emptyFlow, focusOn, forgetSession, startRead, type State } from './staff-import-state';

// What a history answer does to the screen: whose session it is, which statuses moved, and which
// part of the current card it still confirms.

type Fresh = Readonly<{
  entities: ReadonlySet<string>;
  submissions: ReadonlyMap<string, StaffSubmission>;
  /** The whole history fits this page, so a missing list is gone and not merely elsewhere. */
  complete: boolean;
}>;

function isSpent(predecessor: StaffSubmission | null, fresh: Fresh): boolean {
  if (!predecessor) return false;
  const shown = fresh.submissions.get(predecessor.listId);
  return shown ? !shown.correctable : fresh.complete;
}

function reconcile(state: State, fresh: Fresh, wasConcealed: boolean): State {
  const { flow } = state;
  const unresolved = flow.at === 'attempt' && flow.attempt.unresolved;
  const drop = (note: Parameters<typeof emptyFlow>[0]): State => ({
    ...state,
    flow: emptyFlow(note),
    request: null,
  });
  if (fresh.entities.size === 0) return drop(unresolved ? 'openDropped' : null);

  switch (flow.at) {
    case 'choose': {
      const { entity, predecessor } = flow.draft;
      if (entity && !fresh.entities.has(entity)) return drop('entityGone');
      if (!isSpent(predecessor, fresh)) return state;
      const draft = { ...flow.draft, predecessor: null };
      return { ...state, flow: { ...flow, draft, note: 'correctionUsed' }, request: null };
    }
    case 'blocked': {
      if (!fresh.entities.has(flow.source.entity)) return drop('entityGone');
      if (!isSpent(flow.source.predecessor, fresh)) return state;
      const source = { ...flow.source, predecessor: null };
      return { ...state, flow: { ...flow, source, note: 'correctionUsed' } };
    }
    case 'attempt': {
      const { file, entity, predecessor } = flow.attempt;
      if (!fresh.entities.has(entity)) return drop(unresolved ? 'openDropped' : 'entityGone');
      if (!isSpent(predecessor, fresh)) return state;
      if (!unresolved) {
        const draft = { file, entity, predecessor: null };
        return { ...state, flow: { at: 'choose', draft, note: 'correctionUsed' }, request: null };
      }
      // Our own unconfirmed submission may be what used it, so only the permission to send ends.
      return {
        ...state,
        flow: { ...flow, proof: null, note: 'correctionUsed' },
        request: state.request?.kind === 'renew' ? null : state.request,
      };
    }
    case 'done': {
      if (!fresh.entities.has(flow.origin.entity)) return drop('resultCleared');
      if (flow.listIds.every(id => fresh.submissions.has(id))) return state;
      // The history is the actor's own under exact live assignments: a recorded list missing from
      // all of it is one the actor may no longer read.
      if (flow.kind === 'recorded' && fresh.complete) return drop('resultCleared');
      if (!wasConcealed) return state;
      const id = state.sequence + 1;
      return { ...state, sequence: id, request: { id, kind: 'verify', result: flow } };
    }
  }
}

export function onListed(state: State, id: number, answer: ListAnswer): State {
  const { reading } = state;
  if (reading?.id !== id) return state;
  const answered: State = { ...state, reading: null };

  if (answer.status === 'failed') {
    if (answer.code !== 'refused') {
      const failed: State = { ...answered, scope: { ...state.scope, read: 'failed' } };
      return reading.retried ? focusOn(failed, 'retry') : failed;
    }
    const refused: State = {
      ...answered,
      epoch: null,
      statuses: new Map(),
      flow: emptyFlow(),
      request: null,
      scope: { read: 'refused', page: 1, list: null, concealed: false },
    };
    return reading.retried ? focusOn(refused, 'retry') : refused;
  }

  const { imports, viewer } = answer;
  const changed = state.epoch !== null && state.epoch !== viewer;
  const own = changed ? forgetSession(answered) : answered;
  // The earlier session chose this page; the new one starts at its own first page.
  if (changed && reading.page > 1) return startRead(own, 1);

  const fresh: Fresh = {
    entities: new Set(imports.entities.map(entity => entity.id)),
    submissions: new Map(imports.submissions.map(item => [item.listId, item])),
    complete: reading.page === 1 && !imports.hasMore,
  };
  const listed: State = {
    ...own,
    epoch: viewer,
    statuses: mergeStatuses(own.statuses, imports.submissions, 'history'),
    scope: { read: 'ready', page: reading.page, list: imports, concealed: false },
  };
  const next = reconcile(listed, fresh, state.scope.concealed);
  return reading.retried ? focusOn(next, 'card') : next;
}
