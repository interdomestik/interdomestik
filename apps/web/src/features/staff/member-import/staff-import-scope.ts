import { mergeStatuses } from '@/components/membership/member-import-status';
import type { ListAnswer, Source, StaffSubmission } from './staff-import-contract';
import {
  emptyFlow,
  focusOn,
  forgetSession,
  send,
  startRead,
  type State,
} from './staff-import-state';

// What a history answer does to the screen: whose session it is, which statuses moved, and which
// part of the current card it still confirms.

type Fresh = Readonly<{
  entities: ReadonlySet<string>;
  submissions: ReadonlyMap<string, StaffSubmission>;
  /** The whole history fits this page, so a missing list is gone and not merely elsewhere. */
  complete: boolean;
}>;

/** The returned list a card replaces: still correctable, used up, or not said by this page. */
type Correction = Readonly<{
  predecessor: StaffSubmission | null;
  note: 'correctionUsed' | 'correctionUnconfirmed' | null;
}>;
function correctionOf(
  predecessor: StaffSubmission | null,
  fresh: Fresh,
  concealed: boolean
): Correction {
  if (!predecessor) return { predecessor, note: null };
  const shown = fresh.submissions.get(predecessor.listId);
  if (shown?.correctable) return { predecessor: shown, note: null };
  if (shown || fresh.complete) return { predecessor: null, note: 'correctionUsed' };
  // It may have been used up on its way to another page.
  return concealed
    ? { predecessor: null, note: 'correctionUnconfirmed' }
    : { predecessor, note: null };
}

/**
 * Keeps of the current card what the fresh history confirms. After a concealment that means the item
 * itself: an entity in the list says nothing about the assignment behind a checked group, so such a
 * card is asked for at the server, and what no page shows is not restored.
 */
function reconcile(state: State, fresh: Fresh, wasConcealed: boolean, recheck: boolean): State {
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
      const { file, entity } = flow.draft;
      if (entity && !fresh.entities.has(entity)) return drop('entityGone');
      const { predecessor, note } = correctionOf(flow.draft.predecessor, fresh, wasConcealed);
      const draft = { ...flow.draft, predecessor };
      if (note) return { ...state, flow: { ...flow, draft, note }, request: null };
      const kept: State = { ...state, flow: { ...flow, draft } };
      return recheck && file && entity && !state.request
        ? send(kept, { kind: 'check', source: { file, entity, predecessor } })
        : kept;
    }
    case 'blocked': {
      const { file, entity } = flow.source;
      if (!fresh.entities.has(entity)) return drop('entityGone');
      const { predecessor, note } = correctionOf(flow.source.predecessor, fresh, wasConcealed);
      if (note && wasConcealed) return chooseAgain(state, { file, entity, predecessor }, note);
      const next = { ...flow, source: { ...flow.source, predecessor }, note: note ?? flow.note };
      const kept: State = { ...state, flow: next };
      return wasConcealed ? send(kept, { kind: 'verify', shown: next }) : kept;
    }
    case 'attempt': {
      const { file, entity } = flow.attempt;
      if (!fresh.entities.has(entity)) return drop(unresolved ? 'openDropped' : 'entityGone');
      const { predecessor, note } = correctionOf(flow.attempt.predecessor, fresh, wasConcealed);
      if (!unresolved) {
        if (note) return chooseAgain(state, { file, entity, predecessor }, note);
        // Without a proof the card offers a new check only, which asks the server anyway.
        return wasConcealed && flow.proof ? send(state, { kind: 'verify', shown: flow }) : state;
      }
      // Our own unconfirmed submission may be what used it, so only the permission to send ends.
      const used = note === 'correctionUsed';
      if (!wasConcealed) {
        if (!used) return state;
        const request = state.request?.kind === 'renew' ? null : state.request;
        return { ...state, flow: { ...flow, proof: null, note }, request };
      }
      if (state.request) return state;
      const ended = flow.proof ? 'renewalEnded' : flow.note;
      const open = { ...flow, proof: null, preview: null, note: used ? note : ended };
      return send({ ...state, flow: open }, { kind: 'verify', shown: open });
    }
    case 'done': {
      if (!fresh.entities.has(flow.origin.entity)) return drop('resultCleared');
      if (flow.listIds.every(id => fresh.submissions.has(id))) return state;
      // The history is the actor's own under exact live assignments: a recorded list missing from
      // all of it is one the actor may no longer read.
      if (flow.kind === 'recorded' && fresh.complete) return drop('resultCleared');
      return wasConcealed ? send(state, { kind: 'verify', shown: flow }) : state;
    }
  }
}

/** The file is the person's own choice and stays; the check it had does not. */
const chooseAgain = (state: State, draft: Source, note: Correction['note']): State => ({
  ...state,
  flow: { at: 'choose', draft, note },
  request: null,
});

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
  const next = reconcile(listed, fresh, state.scope.concealed, reading.recheck);
  return reading.retried ? focusOn(next, 'card') : next;
}
