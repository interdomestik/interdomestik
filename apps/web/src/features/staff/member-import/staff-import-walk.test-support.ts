import {
  mark,
  step,
  type Lane,
  type Sent,
  type Trace,
} from '@/components/membership/member-import-walk.test-support';
import type { ImportAnswer, ListAnswer, StaffSubmission } from './staff-import-contract';
import { reduce } from './staff-import-reducer';
import {
  initialState,
  viewOf,
  type Event,
  type ImportRequest,
  type State,
} from './staff-import-state';

// The staff screen for the shared walker. Its fake server marks every displayable field and every
// permission of an answer with the number of the request that it answers. The chosen file is the
// person's own and is not marked: it may stay, but never for another session.

const CODES = ['refused', 'conflict', 'stale', 'unavailable', 'invalid', 'lost'] as const;
export const sheet = new File(['a,b'], 'own-list.csv');
const item = (id: number, listId: string, current: string): StaffSubmission => ({
  listId,
  entity: 'entity-1',
  label: { kind: 'company', name: `Company ${mark(id)}` },
  position: 1,
  total: 1,
  rowCount: 1,
  submittedAt: '2026-12-20T09:00:00.000Z',
  verifiedAt: '2026-12-20T09:00:00.000Z',
  recorded: 'submitted',
  current,
  correctable: current === 'rejected',
});
const entity = (id: number, entityId = 'entity-1') => ({
  id: entityId,
  name: `Entity ${mark(id)}`,
});
export const listing = {
  returned: (id: number) => ({
    entities: [entity(id)],
    submissions: [item(id, 'returned', 'rejected')],
  }),
  spent: (id: number) => ({
    entities: [entity(id)],
    submissions: [{ ...item(id, 'returned', 'rejected'), correctable: false }],
  }),
  recorded: (id: number) => ({
    entities: [entity(id)],
    submissions: [item(id, 'list-1', 'pending')],
  }),
  elsewhere: (id: number) => ({ entities: [entity(id)], submissions: [], hasMore: true }),
  replaced: (id: number) => ({ entities: [entity(id, 'entity-2')], submissions: [] }),
  ended: () => ({ entities: [], submissions: [] }),
} as const;
export const listed = (id: number, name: keyof typeof listing, viewer = 'A'): Event => ({
  type: 'listed',
  id,
  answer: {
    status: 'listed',
    viewer,
    imports: { hasMore: false, ...listing[name](id) },
  } as ListAnswer,
});
const bodies = {
  unknown: () => ({ status: 'unknown' }),
  found: (id: number) => ({
    status: 'found',
    kind: 'recorded',
    lists: [{ listId: 'list-1', recorded: 'submitted', current: 'pending' }],
    fileName: mark(id),
  }),
  existing: () => ({
    status: 'found',
    kind: 'existing',
    lists: [{ listId: 'list-1', recorded: 'submitted', current: 'pending' }],
  }),
  format: (id: number) => ({
    status: 'format',
    preview: { ok: false, lines: [{ line: 2, issues: [{ code: 'field', field: mark(id) }] }] },
  }),
  eligible: (id: number) => ({
    status: 'eligible',
    ready: {
      status: 'eligible',
      key: 'key-1',
      intent: 'intent-1',
      proof: `proof ${mark(id)}`,
      expiresAt: 1,
      groups: [{ position: 1, rowCount: 1, label: { kind: 'company', name: mark(id) } }],
    },
    // Added by the request layer, which alone can open the original request.
    original: { fileName: `renewed ${mark(id)}`, entity: 'entity-1', predecessor: 'returned' },
  }),
};
export const answered = (id: number, name: keyof typeof bodies, viewer = 'A'): Event => ({
  type: 'answered',
  id,
  answer: { ...bodies[name](id), viewer } as unknown as ImportAnswer,
});
export const failed = (
  type: 'listed' | 'answered',
  id: number,
  code: (typeof CODES)[number]
): Event => ({ type, id, answer: { status: 'failed', code } });

const ANSWERS: Record<ImportRequest['kind'], readonly (keyof typeof bodies)[]> = {
  check: ['eligible', 'format', 'existing'],
  submit: ['found', 'existing', 'unknown'],
  outcome: ['found', 'existing', 'unknown'],
  renew: ['eligible', 'format', 'found', 'existing'],
};
const VIEWERS = ['A', 'B'];
const lists = Object.keys(listing) as (keyof typeof listing)[];
const readAnswers = (id: number) => [
  ...lists.flatMap(name => VIEWERS.map(viewer => listed(id, name, viewer))),
  ...CODES.map(code => failed('listed', id, code)),
];
const requestAnswers = (id: number, kind: ImportRequest['kind']) => [
  ...ANSWERS[kind].flatMap(name => VIEWERS.map(viewer => answered(id, name, viewer))),
  ...CODES.map(code => failed('answered', id, code)),
];

function tokenOf({ flow }: State): string {
  if (flow.at === 'checked') return flow.ready.proof;
  return flow.at === 'attempt' ? (flow.proof?.token ?? '') : '';
}

function sentOf({ request }: State): Sent | null {
  if (!request) return null;
  const { id, kind } = request;
  if (kind === 'submit') return { id, kind: 'write', again: request.first === null };
  return { id, kind: kind === 'check' ? 'other' : kind };
}

export const staffLane: Lane<State, Event> = {
  initial: initialState,
  reduce,
  reading: state => state.reading?.id ?? null,
  request: sentOf,
  shown: state => ({ ...state, kept: null }),
  keeps: ({ flow, kept }) =>
    kept !== null ||
    flow.at !== 'choose' ||
    flow.draft.file !== null ||
    flow.draft.predecessor !== null,
  epochOf: state => state.epochNo,
  signature: state =>
    [
      viewOf(state),
      state.scope.read,
      state.kept &&
        ('sent' in state.kept
          ? 'open'
          : [state.kept.file !== null, state.kept.entity, state.kept.predecessor]),
      state.scope.list?.submissions[0]?.listId,
      state.scope.list?.entities[0]?.id,
      state.request?.kind,
      state.request?.kind === 'submit' && state.request.first === null,
      state.reading !== null,
      state.flow.at === 'choose' && [
        state.flow.draft.file !== null,
        state.flow.draft.entity,
        state.flow.draft.predecessor !== null,
      ],
      state.flow.at === 'attempt' && [
        state.flow.attempt.checked,
        state.flow.attempt.shown !== null,
        state.flow.preview !== null,
      ],
    ].join(' '),
  events: (state, _epoch, late) => [
    ...(['resume', 'retry', 'cancelCorrection', 'check', 'outcome', 'renew'] as const).map(
      type => ({ type })
    ),
    { type: 'page', page: 2 },
    ...[...VIEWERS, null].flatMap(viewer =>
      [sheet, null].map(file => ({ type: 'chooseFile' as const, file, viewer }))
    ),
    { type: 'chooseEntity', entity: 'entity-1' },
    { type: 'correct', listId: 'returned' },
    { type: 'submit', verified: true },
    { type: 'submit', verified: false },
    { type: 'leave', confirmed: false },
    { type: 'leave', confirmed: true },
    { type: 'expired', token: tokenOf(state) },
    ...(state.reading ? readAnswers(state.reading.id) : []),
    ...(state.request ? requestAnswers(state.request.id, state.request.kind) : []),
    listed(late, 'recorded'),
    answered(late, 'found'),
    answered(late, 'eligible'),
    failed('answered', late, 'refused'),
  ],
};

export const go = (trace: Trace<State>, event: Event) => step(staffLane, trace, event);
