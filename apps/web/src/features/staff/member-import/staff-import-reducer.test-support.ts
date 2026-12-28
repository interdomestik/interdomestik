import type { FailureCode } from '@/components/membership/member-import-answers';
import { openSealed } from '@/components/membership/member-import-sealed';
import type {
  Eligible,
  ImportAnswer,
  Named,
  StaffImports,
  StaffSubmission,
} from './staff-import-contract';
import { reduce } from './staff-import-reducer';
import { draftOf, initialState, type Event, type State } from './staff-import-state';

// Builders and the shared journey of the pure tests of the staff import reducer.
export const item = (listId: string, current = 'pending', patch = {}): StaffSubmission => ({
  listId,
  entity: 'entity-1',
  label: { kind: 'broker' },
  position: 1,
  total: 1,
  rowCount: 1,
  submittedAt: '2026-12-20T09:00:00.000Z',
  verifiedAt: '2026-12-20T09:00:00.000Z',
  recorded: 'submitted',
  current,
  correctable: current === 'rejected',
  ...patch,
});
export const imports = (submissions: StaffSubmission[] = [], patch = {}): StaffImports => ({
  entities: [{ id: 'entity-1', name: 'Entity' }],
  submissions,
  hasMore: false,
  ...patch,
});
export const sheet = new File(['a,b'], 'list.csv');
export const other = new File(['c,d'], 'other.csv');
const ready = (proof = 'proof-1'): Eligible => ({
  status: 'eligible',
  key: 'key-1',
  intent: 'intent-1',
  proof,
  expiresAt: 1,
  groups: [{ position: 1, rowCount: 1, label: { kind: 'direct' } }],
});

export function checkEvent(state: State): Extract<Event, { type: 'check' }> {
  const of = state.flow.at === 'choose' ? state.flow.draft.file : null;
  return { type: 'check', of, copy: of };
}
export const checking = (state: State) => reduce(state, checkEvent(state));
export const run = (state: State, ...events: (Event | typeof checking)[]) =>
  events.reduce<State>(
    (current, event) => (typeof event === 'function' ? event(current) : reduce(current, event)),
    state
  );
export const listed = (state: State, list = imports(), viewer = 'A') =>
  reduce(state, {
    type: 'listed',
    id: state.reading?.id ?? -1,
    answer: { status: 'listed', lists: list, viewer },
  });
export const listFailed = (state: State, code: FailureCode) =>
  reduce(state, {
    type: 'listed',
    id: state.reading?.id ?? -1,
    answer: { status: 'failed', code },
  });
export const answered = (state: State, answer: ImportAnswer) =>
  reduce(state, { type: 'answered', id: state.request?.id ?? -1, answer });
export const eligible = (proof?: string, original: Named | null = null): ImportAnswer => ({
  status: 'eligible',
  ready: ready(proof),
  original,
  viewer: 'A',
});
/** The answer to a renewal: only that one says again what the original request was. */
export const again = (proof = 'proof-2') =>
  eligible(proof, { fileName: 'list.csv', entity: 'entity-1', predecessor: null });
export const failed = (code: FailureCode): ImportAnswer => ({ status: 'failed', code });
export const unknown: ImportAnswer = { status: 'unknown', viewer: 'A' };
export const format: ImportAnswer = {
  status: 'format',
  preview: { ok: false, lines: [{ line: 2, issues: [{ code: 'expired' }] }] },
  viewer: 'A',
};
export const recorded = (current = 'pending', viewer = 'A'): ImportAnswer => ({
  status: 'found',
  kind: 'recorded',
  lists: [{ listId: 'list-1', recorded: 'submitted', current }],
  viewer,
});

export const open = (list = imports()) => listed(initialState, list);
export const chosen = (list = imports()) =>
  reduce(open(list), {
    type: 'chooseFile',
    file: sheet,
    viewer: 'A',
    entity: 'entity-1',
    corrects: null,
  });
export const confirmable = (list = imports()) => answered(checking(chosen(list)), eligible());
export const sending = (state = confirmable()) => reduce(state, { type: 'submit', verified: true });
export const lost = (state = confirmable()) => answered(sending(state), failed('lost'));
export const asked = (state = lost()) => answered(reduce(state, { type: 'outcome' }), unknown);
export const renewed = (state = asked()) => answered(reduce(state, { type: 'renew' }), again());
export const done = () => listed(answered(sending(), recorded()), imports([item('list-1')]));
export const correcting = () =>
  run(
    open(imports([item('returned', 'rejected')])),
    { type: 'correct', listId: 'returned' },
    { type: 'chooseFile', file: sheet, viewer: 'A', entity: 'entity-1', corrects: 'returned' },
    checking
  );
/** The chosen file itself. A subset match on a `File` also takes null for it. */
export const fileOf = (state: State) => draftOf(state)?.file ?? null;
/** The submission that was sent and that nobody has confirmed. A test that expects one fails without. */
export const attemptOf = (state: State) => {
  if (!state.owed) throw new Error(`no open submission in ${state.flow.at}`);
  return state.owed;
};
/** The original request behind the open submission, as only the request layer reads it. */
export const originalOf = (state: State) => openSealed(attemptOf(state).sent);
