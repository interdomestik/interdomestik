import type { ListAnswer, ReviewItem, ReviewLists, Target } from './review-contract';
import {
  queueFlow,
  rules,
  send,
  statusOf,
  type Flow,
  type Note,
  type Owed,
  type State,
} from './review-state';

// What a list answer does to the screen. Rule (a) for the cards of the review: after fresh lists a
// card stays only as those lists show it. Everything else is asked for again, or goes.

const decidedIn = (lists: ReviewLists, listId: string) =>
  lists.history.find(shown => shown.listId === listId);
const decided = (item: ReviewItem): Flow => ({
  at: 'done',
  kind: 'decided',
  listId: item.listId,
  item,
});

function allow(state: State, kept: Target | null): State {
  const { flow, scope } = state;
  const blank = (note: Note | null): State => ({ ...state, flow: queueFlow(note), request: null });
  if (!scope.lists?.assigned) return blank(null);
  if (flow.at === 'done') {
    // A result stays as the fresh history shows it; only that holds the actor's own receipt.
    const item = decidedIn(scope.lists, flow.listId);
    return item ? { ...state, flow: { ...flow, item } } : blank('resultCleared');
  }
  // The list on the card, or the one a collapse kept. A list that is being opened answers itself.
  const at = flow.at === 'detail' ? flow.item : kept;
  if (!at) return state;
  const { entity, listId } = at;
  // The terminal state ends it, whoever decided. The history itself says whether the receipt is own.
  const item = decidedIn(scope.lists, listId);
  if (item) return { ...state, flow: decided(item), request: null };
  const waits = scope.lists.pending.some(shown => shown.listId === listId);
  if (flow.at === 'detail' && waits && statusOf(state, flow.item) === 'pending') return state;
  // These pages do not show it as waiting. It is loaded by its id: the server says what it is now.
  const note = flow.at === 'queue' ? flow.note : null;
  return send(blank(null), { kind: 'load', target: { entity, listId }, note });
}

/** The terminal state of the list ends an open decision too. */
function settled({ scope }: State, { about }: Owed): Flow | null {
  const item = scope.lists && decidedIn(scope.lists, about.listId);
  return item ? decided(item) : null;
}

export const onListed = (state: State, id: number, answer: ListAnswer): State =>
  rules.listed(state, id, answer, {
    // Last and later wins: a list on both pages has its decision.
    facts: lists => [...lists.pending, ...lists.history],
    assigned: lists => lists.assigned,
    allow,
    settled,
  });
