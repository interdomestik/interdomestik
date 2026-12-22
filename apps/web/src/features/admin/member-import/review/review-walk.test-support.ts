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
import {
  initialState,
  isCardConcealed,
  viewOf,
  type Event,
  type ReviewRequest,
  type State,
} from './review-state';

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
export const listed = (id: number, name: keyof typeof listing, viewer = 'A'): Event => ({
  type: 'listed',
  id,
  answer: {
    status: 'listed',
    viewer,
    lists: { assigned: true, morePending: false, moreHistory: false, ...listing[name](id) },
  } as ListAnswer,
});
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
export const answered = (id: number, name: keyof typeof bodies, viewer = 'A'): Event => ({
  type: 'answered',
  id,
  answer: { ...bodies[name](id), viewer } as unknown as ReviewAnswer,
});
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
  verify: ['pending', 'recorded', 'decided', 'unknown'],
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
  const { id, kind } = request;
  if (kind === 'decide') return { id, kind: 'write', again: !request.first };
  if (kind === 'verify') return { id, kind: request.shown.at === 'attempt' ? 'outcome' : 'other' };
  return { id, kind: kind === 'outcome' || kind === 'renew' ? kind : 'other' };
}

export const reviewLane: Lane<State, Event> = {
  initial: initialState,
  reduce,
  reading: state => state.reading?.id ?? null,
  request: sentOf,
  // At f323c9c00 the record is the concealed state itself, so only what is not concealed counts.
  shown: state => ({
    lists: state.scope.concealed ? null : state.scope.lists,
    flow: isCardConcealed(state) ? null : state.flow,
  }),
  keeps: state => state.flow.at !== 'queue',
  signature: state =>
    [
      viewOf(state),
      state.scope.read,
      state.scope.concealed,
      state.scope.lists ? state.scope.lists.pending.length + state.scope.lists.history.length : '-',
      state.request?.kind,
      state.request?.kind === 'decide' && [state.request.first, state.request.carried],
      state.reading !== null,
      state.reading?.reopen != null,
      state.flow.at,
      state.flow.at === 'detail' &&
        state.flow.draft && [state.flow.draft.choice, state.flow.draft.reason !== null],
      state.flow.at === 'attempt' && state.flow.attempt.asked,
    ].join(' '),
  events: (state, epoch, late) => [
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
    ...(state.reading ? readAnswers(state.reading.id) : []),
    ...(state.request ? requestAnswers(state.request.id, state.request.kind) : []),
    listed(late, 'decided'),
    answered(late, 'recorded'),
    answered(late, 'pending'),
    failed('answered', late, 'refused'),
  ],
};

export const go = (trace: Trace<State>, event: Event) => step(reviewLane, trace, event);
