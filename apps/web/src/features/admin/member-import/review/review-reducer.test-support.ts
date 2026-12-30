import type { FailureCode } from '@/components/membership/member-import-answers';
import type { Decision, Evidence, ReviewAnswer, ReviewItem, ReviewLists } from './review-contract';
import { reduce } from './review-reducer';
import { openSealed } from '@/components/membership/member-import-sealed';
import { initialState, type Event, type State } from './review-state';

// Builders and the shared journey of the pure tests of the review reducer.
export const item = (listId = 'list-1', patch: Partial<ReviewItem> = {}): ReviewItem => ({
  listId,
  entity: 'entity-1',
  entityName: 'Entity',
  label: { kind: 'broker' },
  version: '1',
  rowCount: 1,
  submittedAt: '2026-12-20T09:00:00.000Z',
  verifiedAt: '2026-12-20T09:00:00.000Z',
  decidedAt: null,
  current: 'pending',
  own: null,
  ...patch,
});
export const past = (current = 'approved', own: ReviewItem['own'] = null, listId = 'list-1') =>
  item(listId, { current, own, decidedAt: '2026-12-21T09:00:00.000Z' });
export const lists = (
  pending: ReviewItem[] = [],
  history: ReviewItem[] = [],
  patch: Partial<ReviewLists> = {}
): ReviewLists => ({
  assigned: true,
  pending,
  morePending: false,
  history,
  moreHistory: false,
  ...patch,
});
export const elsewhere = () => lists([item('list-2')], [], { moreHistory: true });

export const run = (state: State, ...events: Event[]) =>
  events.reduce((current, event) => reduce(current, event), state);
export const listed = (state: State, answer = lists([item()]), viewer = 'A') =>
  reduce(state, {
    type: 'listed',
    id: state.reading?.id ?? -1,
    answer: { status: 'listed', lists: answer, viewer },
  });
export const listFailed = (state: State, code: FailureCode) =>
  reduce(state, {
    type: 'listed',
    id: state.reading?.id ?? -1,
    answer: { status: 'failed', code },
  });
export const resumed = (state: State, answer?: ReviewLists, viewer?: string) =>
  listed(reduce(state, { type: 'page', pages: {} }), answer, viewer);
export const answered = (state: State, answer: ReviewAnswer) =>
  reduce(state, { type: 'answered', id: state.request?.id ?? -1, answer });

export const evidence = (approval: Evidence['approval'] = 'ready'): Evidence => ({
  approval,
  capacity: null,
  rows: [{ position: 1, kind: 'receipt', through: '2027-11-30' }],
});
export const DUPLICATE: Decision = { choice: 'rejected', reason: 'duplicate' };
export const failed = (code: FailureCode): ReviewAnswer => ({ status: 'failed', code });
export const unknown: ReviewAnswer = { status: 'unknown', viewer: 'A' };
export const pending = (view = 'view-1', approval?: Evidence['approval']): ReviewAnswer => ({
  status: 'pending',
  item: item(),
  evidence: evidence(approval),
  view,
  expiresAt: 1,
  viewer: 'A',
});
export const ready = (proof = 'proof-1'): ReviewAnswer => ({
  status: 'ready',
  item: item(),
  decision: DUPLICATE,
  evidence: evidence(),
  key: 'key-1',
  intent: 'intent-1',
  proof,
  expiresAt: 1,
  viewer: 'A',
});
export const recorded = (
  current = 'rejected',
  effect = 'rejected',
  viewer = 'A'
): ReviewAnswer => ({
  status: 'recorded',
  effect: { status: 'recorded', listId: 'list-1', recorded: effect, current },
  viewer,
});
export const decided = (shown = past()): ReviewAnswer => ({
  status: 'decided',
  item: shown,
  viewer: 'A',
});

export const own = { recorded: 'rejected', reason: 'duplicate' };
export const queue = (answer?: ReviewLists) => listed(initialState, answer);
export const detail = (answer = pending()) =>
  answered(reduce(queue(), { type: 'open', listId: 'list-1' }), answer);
/** The open dialog with a complete choice. */
export const chosen = () =>
  run(detail(), { type: 'choose', choice: 'rejected' }, { type: 'reason', reason: 'duplicate' });
export const preparing = () => reduce(chosen(), { type: 'confirm' });
export const deciding = () => answered(preparing(), ready());
export const lost = () => answered(deciding(), failed('lost'));
export const asked = () => answered(reduce(lost(), { type: 'outcome' }), unknown);
export const renewed = () => answered(reduce(asked(), { type: 'renew' }), ready('proof-2'));
/** The recorded return, with the fresh history that holds the actor's own receipt. */
export const done = () =>
  listed(answered(deciding(), recorded()), lists([], [past('rejected', own)]));
/** The decision that was sent and that nobody has confirmed. A test that expects one fails without. */
export const attemptOf = (state: State) => {
  if (!state.owed) throw new Error(`no open decision in ${state.flow.at}`);
  return state.owed;
};
/** The original request behind the open decision, as only the request layer reads it. */
export const originalOf = (state: State) => openSealed(attemptOf(state).sent);
