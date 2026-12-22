import {
  mark,
  own,
  step,
  type Lane,
  type Sent,
  type Trace,
} from '@/components/membership/member-import-walk.test-support';
import type { ListAnswer, Reason, ReviewAnswer, ReviewItem } from './review-contract';
import { reduce } from './review-reducer';
import { initialState, viewOf, type Event, type ReviewRequest, type State } from './review-state';

// The review screen for the shared walker. Its fake server marks every displayable field and every
// permission of an answer with the number of the request that it answers.

const CODES = ['refused', 'conflict', 'stale', 'unavailable', 'invalid', 'lost'] as const;
const item = (id: number, current = 'pending', receipt = false): ReviewItem => ({
  listId: 'list-1',
  entity: 'entity-1',
  entityName: `Entity ${mark(id)}`,
  label: { kind: 'company', name: `Company ${mark(id)}` },
  version: `Version ${mark(id)}`,
  rowCount: 1,
  submittedAt: '2026-12-20T09:00:00.000Z',
  verifiedAt: '2026-12-20T09:00:00.000Z',
  decidedAt: current === 'pending' ? null : '2026-12-21T09:00:00.000Z',
  current,
  own: receipt ? { recorded: 'rejected', reason: `Reason ${mark(id)}` } : null,
});
export const listing = {
  pending: (id: number) => ({ pending: [item(id)], history: [] }),
  decided: (id: number) => ({ pending: [], history: [item(id, 'rejected', true)] }),
  elsewhere: () => ({ pending: [], history: [], moreHistory: true }),
  empty: () => ({ pending: [], history: [] }),
  ended: () => ({ pending: [], history: [], assigned: false }),
} as const;
export const listed = (id: number, name: keyof typeof listing, viewer = 'A') =>
  ({ type: 'listed', id, says: name, answer: listAnswer(id, name, viewer) }) as Event;
const listAnswer = (id: number, name: keyof typeof listing, viewer: string) =>
  ({
    status: 'listed',
    viewer,
    lists: { assigned: true, morePending: false, moreHistory: false, ...listing[name](id) },
  }) as ListAnswer;
const evidence = (id: number) => ({
  approval: 'ready' as const,
  capacity: null,
  rows: [{ position: 1, kind: `Kind ${mark(id)}`, through: null }],
});
const bodies = {
  unknown: () => ({ status: 'unknown' }),
  recorded: () => ({
    status: 'recorded',
    effect: { status: 'recorded', listId: 'list-1', recorded: 'rejected', current: 'rejected' },
  }),
  decided: (id: number) => ({ status: 'decided', item: item(id, 'rejected') }),
  pending: (id: number) => ({
    status: 'pending',
    item: item(id),
    evidence: evidence(id),
    view: `view ${mark(id)}`,
    expiresAt: 1,
  }),
  ready: (id: number) => ({
    status: 'ready',
    item: item(id),
    evidence: evidence(id),
    // Added by the request layer, which alone can open the original request.
    decision: { choice: 'rejected', reason: `Reason ${mark(id)}` },
    key: 'key-1',
    intent: 'intent-1',
    proof: `proof ${mark(id)}`,
    expiresAt: 1,
  }),
};
export const answered = (id: number, name: keyof typeof bodies, viewer = 'A') =>
  ({
    type: 'answered',
    id,
    says: name,
    answer: { ...bodies[name](id), viewer } as unknown as ReviewAnswer,
  }) as Event;
export const failed = (
  type: 'listed' | 'answered',
  id: number,
  code: (typeof CODES)[number]
): Event => ({ type, id, answer: { status: 'failed', code } });

const ANSWERS: Record<ReviewRequest['kind'], readonly (keyof typeof bodies)[]> = {
  load: ['pending', 'decided'],
  prepare: ['ready', 'decided'],
  decide: ['recorded', 'unknown'],
  outcome: ['recorded', 'unknown'],
  renew: ['ready', 'recorded', 'decided'],
};
const VIEWERS = ['A', 'B'];
const lists = Object.keys(listing) as (keyof typeof listing)[];
const readAnswers = (id: number) => [
  ...lists.flatMap(name => VIEWERS.map(viewer => listed(id, name, viewer))),
  ...CODES.map(code => failed('listed', id, code)),
];
const requestAnswers = (id: number, kind: ReviewRequest['kind']) => [
  ...ANSWERS[kind].flatMap(name => VIEWERS.map(viewer => answered(id, name, viewer))),
  ...CODES.map(code => failed('answered', id, code)),
];

function permitOf({ flow }: State): string {
  if (flow.at === 'detail') return flow.view?.token ?? 'none';
  return flow.at === 'attempt' ? (flow.proof?.token ?? 'none') : 'none';
}

function sentOf({ request }: State): Sent | null {
  if (!request) return null;
  const { id, kind: ask } = request;
  if (ask === 'decide') return { id, kind: 'write', again: !request.first, ask };
  return { id, kind: ask === 'outcome' || ask === 'renew' ? ask : 'other', ask };
}

/** What the card needs an answer for: the list as it waits, its decision, the original request. */
function claimsOf({ flow }: State): readonly string[] {
  if (flow.at === 'detail') return [`pending:${flow.item.listId}`];
  if (flow.at === 'done') return [`decided:${flow.listId}`];
  return flow.at === 'attempt' && (flow.attempt.shown || flow.proof) ? ['original'] : [];
}

function grantsOf(_before: State, event: Event): readonly string[] {
  if (event.type === 'listed' && event.answer.status === 'listed') {
    const { pending, history } = event.answer.lists;
    return [
      ...pending.map(({ listId }) => `pending:${listId}`),
      ...history.map(({ listId }) => `decided:${listId}`),
    ];
  }
  if (event.type !== 'answered') return [];
  const { answer } = event;
  switch (answer.status) {
    case 'pending':
      return [`pending:${answer.item.listId}`];
    case 'ready':
      // No list answer says this: the original request comes back only with its own renewal.
      return [`pending:${answer.item.listId}`, 'original'];
    case 'decided':
      return [`decided:${answer.item.listId}`];
    case 'recorded':
      return [`decided:${answer.effect.listId}`];
    default:
      return [];
  }
}

export const reviewLane: Lane<State, Event> = {
  initial: initialState,
  reduce,
  reading: state => state.reading?.id ?? null,
  request: sentOf,
  shown: state => ({ ...state, kept: null }),
  keeps: state => state.kept !== null || state.flow.at !== 'queue',
  owes: state => state.flow.at === 'attempt' || (state.kept?.open ?? null) !== null,
  claims: claimsOf,
  grants: grantsOf,
  results: new Set(['recorded', 'decided']),
  settled: event =>
    event.type === 'listed' &&
    event.answer.status === 'listed' &&
    event.answer.lists.history.some(({ listId }) => listId === 'list-1'),
  epochOf: state => state.epochNo,
  signature: state =>
    [
      viewOf(state),
      state.scope.read,
      state.kept && [state.kept.open !== null],
      state.scope.lists ? state.scope.lists.pending.length + state.scope.lists.history.length : '-',
      state.request?.kind,
      state.request?.kind === 'decide' && state.request.first,
      state.reading !== null,
      state.flow.at,
      state.flow.at === 'detail' &&
        state.flow.draft && [state.flow.draft.choice, state.flow.draft.reason !== null],
      state.flow.at === 'attempt' && [
        state.flow.attempt.checked,
        state.flow.attempt.shown !== null,
      ],
    ].join(' '),
  events: (state, epoch) => [
    ...(
      ['resume', 'retry', 'dismiss', 'confirm', 'reload', 'outcome', 'renew', 'reconfirm'] as const
    ).map(type => ({ type })),
    { type: 'page', pages: { historyPage: 2 } },
    { type: 'open', listId: 'list-1' },
    { type: 'choose', choice: 'approved' },
    { type: 'choose', choice: 'rejected' },
    { type: 'reason', reason: own(epoch) as Reason },
    { type: 'leave', confirmed: false },
    { type: 'leave', confirmed: true },
    { type: 'expired', token: permitOf(state) },
  ],
  answers: (id, ask) =>
    ask === 'read' ? readAnswers(id) : requestAnswers(id, ask as ReviewRequest['kind']),
};

export const go = (trace: Trace<State>, event: Event) => step(reviewLane, trace, event);
