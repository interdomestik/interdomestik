import { checkEvent } from './staff-import-reducer.test-support';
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
  draftOf,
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
/** Chosen in the field of a correction: it is the corrected version of the returned list. */
export const correction = new File(['a,b'], 'for-returned.csv');
/** Chosen while no entity was selected, and for entity-2. A file belongs to what it was chosen for. */
export const loose = new File(['a,b'], 'for-no-entity.csv');
export const second = new File(['a,b'], 'for-entity-2.csv');
const CHOSEN_FOR = new Map([
  [sheet, 'entity-1'],
  [correction, 'entity-1'],
  [loose, ''],
  [second, 'entity-2'],
]);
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
  both: (id: number) => ({ entities: [entity(id), entity(id, 'entity-2')], submissions: [] }),
  ended: () => ({ entities: [], submissions: [] }),
} as const;
export const listed = (id: number, name: keyof typeof listing, viewer = 'A') =>
  ({ type: 'listed', id, says: name, answer: listAnswer(id, name, viewer) }) as Event;
const listAnswer = (id: number, name: keyof typeof listing, viewer: string) =>
  ({
    status: 'listed',
    viewer,
    lists: { hasMore: false, ...listing[name](id) },
  }) as ListAnswer;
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
export const answered = (id: number, name: keyof typeof bodies, viewer = 'A') =>
  ({
    type: 'answered',
    id,
    says: name,
    answer: { ...bodies[name](id), viewer } as unknown as ImportAnswer,
  }) as Event;
export const failed = (
  type: 'listed' | 'answered',
  id: number,
  code: (typeof CODES)[number]
): Event => ({ type, id, answer: { status: 'failed', code } });

const ANSWERS: Record<ImportRequest['kind'], readonly (keyof typeof bodies)[]> = {
  check: ['eligible', 'format', 'existing'],
  write: ['found', 'existing', 'unknown'],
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

function tokenOf({ flow, owed }: State): string {
  if (owed) return owed.proof?.token ?? '';
  return flow.at === 'checked' ? flow.ready.proof : '';
}

function sentOf({ request }: State): Sent | null {
  if (!request) return null;
  const { id, kind: ask } = request;
  if (ask === 'write') return { id, kind: ask, again: request.first === null, ask };
  return { id, kind: ask === 'check' ? 'other' : ask, ask };
}

/**
 * What the file dialog was opened for comes with the file: the entity that this file is for, and
 * `corrects`, the returned list of a correction.
 */
const chooseFile = (file: File | null, viewer: string | null, corrects: string | null = null) =>
  ({
    type: 'chooseFile',
    file,
    viewer,
    entity: file ? CHOSEN_FOR.get(file) : 'entity-1',
    corrects,
  }) as Event;

/** Oracle (a) for the file: it is checked and submitted only under what it was chosen for. */
function misuseOf({ request, flow, owed }: State): readonly string[] {
  const sources = [
    ...(request?.kind === 'check' ? [{ ...request.source, file: request.of }] : []),
    ...(flow.at === 'checked' || flow.at === 'blocked' ? [flow.source] : []),
  ].map(({ file, entity, predecessor }) => ({
    name: file.name,
    for: CHOSEN_FOR.get(file),
    entity,
    corrects: predecessor?.listId ?? null,
  }));
  const sent = owed?.shown
    ? [
        {
          name: owed.shown.fileName,
          for: [...CHOSEN_FOR].find(([file]) => file.name === owed.shown?.fileName)?.[1],
          entity: owed.shown.entity,
          corrects: owed.shown.predecessor,
        },
      ]
    : [];
  // The fake renewal names a file of its own; only what the person chose is judged.
  const known = [...sources, ...sent].filter(used => used.for !== undefined);
  return known.flatMap(used => [
    ...(used.for === used.entity ? [] : ['uses a file under an entity it was not chosen for']),
    ...((used.name === correction.name) === (used.corrects === 'returned')
      ? []
      : ['uses a file under a correction it was not chosen for']),
  ]);
}

/** What the card needs an answer for: the assignment, the returned list, the lists of a result. */
function claimsOf(state: State): readonly string[] {
  const { flow, owed } = state;
  if (owed) return owed.shown || owed.proof ? ['original'] : [];
  if (flow.at === 'done') return flow.listIds.map(id => `listed:${id}`);
  const { file, entity, predecessor } = draftOf(state) ?? { file: null, entity: '' };
  return [
    ...(entity ? [`entity:${entity}`] : []),
    // A file was chosen for one entity, wherever it stands now.
    ...(file && CHOSEN_FOR.get(file) ? [`entity:${CHOSEN_FOR.get(file)}`] : []),
    ...(predecessor ? [`correctable:${predecessor.listId}`] : []),
    ...(file === correction ? ['correctable:returned'] : []),
  ];
}

function grantsOf({ request }: State, event: Event): readonly string[] {
  if (event.type === 'listed' && event.answer.status === 'listed') {
    const { entities, submissions } = event.answer.lists;
    return [
      ...entities.map(({ id }) => `entity:${id}`),
      ...submissions.map(({ listId }) => `listed:${listId}`),
      ...submissions.filter(item => item.correctable).map(({ listId }) => `correctable:${listId}`),
    ];
  }
  if (event.type !== 'answered') return [];
  const { answer } = event;
  if (answer.status === 'found') return answer.lists.map(({ listId }) => `listed:${listId}`);
  if (answer.status !== 'eligible') return [];
  // No history says this: a request to confirm comes only with its own check or renewal.
  if (request?.kind !== 'check') return ['original'];
  const { entity, predecessor } = request.source;
  return [
    'original',
    `entity:${entity}`,
    ...(predecessor ? [`correctable:${predecessor.listId}`] : []),
  ];
}

export const staffLane: Lane<State, Event> = {
  initial: initialState,
  reduce,
  reading: state => state.reading?.id ?? null,
  request: sentOf,
  shown: state => ({ ...state, kept: null }),
  keeps: ({ flow, kept, owed }) =>
    kept !== null ||
    owed !== null ||
    flow.at !== 'choose' ||
    flow.draft.file !== null ||
    flow.draft.predecessor !== null,
  owes: state => state.owed !== null,
  claims: claimsOf,
  misuse: misuseOf,
  grants: grantsOf,
  results: new Set(['found']),
  epochOf: state => state.epochNo,
  signature: state =>
    [
      viewOf(state),
      state.scope.read,
      state.kept && [state.kept.file?.name, state.kept.entity, state.kept.predecessor],
      state.scope.lists?.submissions[0]?.listId,
      state.scope.lists?.submissions[0]?.correctable,
      state.scope.lists?.entities[0]?.id,
      state.request?.kind,
      state.request?.kind === 'write' && state.request.first === null,
      state.reading !== null,
      state.flow.at === 'choose' && [
        state.flow.draft.file?.name,
        state.flow.draft.entity,
        state.flow.draft.predecessor !== null,
      ],
      state.owed && [
        state.owed.checked,
        state.owed.shown !== null,
        state.owed.why !== null,
        state.owed.note,
      ],
    ].join(' '),
  events: state => [
    ...(['retry', 'cancelCorrection', 'outcome', 'renew'] as const).map(type => ({ type })),
    { type: 'page', page: 1 },
    { type: 'page', page: 2 },
    checkEvent(state),
    ...[...VIEWERS, null].flatMap(viewer => [sheet, null].map(file => chooseFile(file, viewer))),
    chooseFile(correction, 'A', 'returned'),
    chooseFile(loose, 'A'),
    chooseFile(second, 'A'),
    { type: 'chooseEntity', entity: 'entity-1' },
    { type: 'chooseEntity', entity: 'entity-2' },
    { type: 'correct', listId: 'returned' },
    { type: 'submit', verified: true },
    { type: 'submit', verified: false },
    { type: 'leave', confirmed: false },
    { type: 'leave', confirmed: true },
    { type: 'expired', token: tokenOf(state) },
  ],
  answers: (id, ask) =>
    ask === 'read' ? readAnswers(id) : requestAnswers(id, ask as ImportRequest['kind']),
};

export const go = (trace: Trace<State>, event: Event) => step(staffLane, trace, event);
