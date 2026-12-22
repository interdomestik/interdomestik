import { describe, expect, it } from 'vitest';
import type {
  Eligible,
  FailureCode,
  ImportAnswer,
  StaffImports,
  StaffSubmission,
} from './staff-import-contract';
import { reduce } from './staff-import-reducer';
import {
  initialState,
  isCardConcealed,
  viewOf,
  type Event,
  type State,
} from './staff-import-state';

const item = (listId: string, current = 'pending', patch = {}): StaffSubmission => ({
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
const imports = (submissions: StaffSubmission[] = [], patch = {}): StaffImports => ({
  entities: [{ id: 'entity-1', name: 'Entity' }],
  submissions,
  hasMore: false,
  ...patch,
});
const sheet = new File(['a,b'], 'list.csv');
const other = new File(['c,d'], 'other.csv');
const ready = (proof = 'proof-1'): Eligible => ({
  status: 'eligible',
  key: 'key-1',
  intent: 'intent-1',
  proof,
  expiresAt: 1,
  groups: [{ position: 1, rowCount: 1, label: { kind: 'direct' } }],
});

const run = (state: State, ...events: Event[]) => events.reduce(reduce, state);
const listed = (state: State, list = imports(), viewer = 'A') =>
  reduce(state, {
    type: 'listed',
    id: state.reading?.id ?? -1,
    answer: { status: 'listed', imports: list, viewer },
  });
const listFailed = (state: State, code: FailureCode) =>
  reduce(state, {
    type: 'listed',
    id: state.reading?.id ?? -1,
    answer: { status: 'failed', code },
  });
const answered = (state: State, answer: ImportAnswer) =>
  reduce(state, { type: 'answered', id: state.request?.id ?? -1, answer });
const eligible = (proof?: string): ImportAnswer => ({
  status: 'eligible',
  ready: ready(proof),
  viewer: 'A',
});
const failed = (code: FailureCode): ImportAnswer => ({ status: 'failed', code });
const unknown: ImportAnswer = { status: 'unknown', viewer: 'A' };
const format: ImportAnswer = {
  status: 'format',
  preview: { ok: false, lines: [{ line: 2, issues: [{ code: 'expired' }] }] },
  viewer: 'A',
};
const recorded = (current = 'pending', viewer = 'A'): ImportAnswer => ({
  status: 'found',
  kind: 'recorded',
  lists: [{ listId: 'list-1', recorded: 'submitted', current }],
  viewer,
});

const open = (list = imports()) => listed(initialState, list);
const chosen = (list = imports()) => reduce(open(list), { type: 'chooseFile', file: sheet });
const confirmable = (list = imports()) =>
  answered(reduce(chosen(list), { type: 'check' }), eligible());
const sending = (state = confirmable()) => reduce(state, { type: 'submit', verified: true });
const lost = (state = confirmable()) => answered(sending(state), failed('lost'));
const asked = (state = lost()) => answered(reduce(state, { type: 'outcome' }), unknown);
const renewed = (state = asked()) =>
  answered(reduce(state, { type: 'renew' }), eligible('proof-2'));
const done = () => listed(answered(sending(), recorded()), imports([item('list-1')]));
const correcting = () =>
  run(
    open(imports([item('returned', 'rejected')])),
    { type: 'correct', listId: 'returned' },
    { type: 'chooseFile', file: sheet },
    { type: 'check' }
  );
const attemptOf = (state: State) => {
  if (state.flow.at !== 'attempt') throw new Error(`no attempt in ${state.flow.at}`);
  return state.flow.attempt;
};

describe('the ordinary journey', () => {
  it('goes from the selection to a recorded result and reads the history again', () => {
    expect(viewOf(initialState)).toBe('loading');
    expect(viewOf(open())).toBe('choose');
    const state = confirmable();
    expect(viewOf(state)).toBe('confirm');
    expect(viewOf(sending(state))).toBe('busy');
    const result = answered(sending(state), recorded());
    expect(viewOf(result)).toBe('done');
    expect(result.statuses.get('list-1')).toBe('pending');
    expect(result.reading).toMatchObject({ page: 1 });
  });

  it('asks for a file and moves the focus to its field', () => {
    const state = reduce(open(), { type: 'check' });
    expect(state.request).toBeNull();
    expect(state.flow).toMatchObject({ at: 'choose', note: 'noFile' });
    expect(state.focus.to).toBe('file');
  });

  it('sends nothing without the self-verification, twice, or during a history read', () => {
    const state = confirmable();
    expect(reduce(state, { type: 'submit', verified: false })).toBe(state);
    const sent = sending(state);
    expect(reduce(sent, { type: 'submit', verified: true })).toBe(sent);
    const reading = reduce(state, { type: 'page', page: 2 });
    expect(reduce(reading, { type: 'submit', verified: true })).toBe(reading);
  });

  it('shows format errors, then takes another file for the same correction', () => {
    const state = reduce(answered(correcting(), format), { type: 'leave', confirmed: false });
    expect(state.flow).toMatchObject({
      at: 'choose',
      draft: { file: null, entity: 'entity-1', predecessor: { listId: 'returned' } },
    });
  });

  it('expires an unsent preview in place without moving the focus', () => {
    const state = confirmable();
    const stale = reduce(state, { type: 'expired', token: 'proof-1' });
    expect(viewOf(stale)).toBe('expired');
    expect(stale.focus).toEqual(state.focus);
    expect(reduce(renewed(), { type: 'expired', token: 'proof-1' })).toEqual(renewed());
  });
});

describe('B2: another session', () => {
  it('forgets everything on the first history answer with another viewer tag', () => {
    const inFlight = sending();
    const lateId = inFlight.request!.id;
    const state = listed(reduce(inFlight, { type: 'resume' }), imports(), 'B');
    expect(state).toMatchObject({
      epoch: 'B',
      request: null,
      sessions: 1,
      flow: { at: 'choose', draft: { file: null, predecessor: null }, note: 'sessionChanged' },
    });
    expect(state.statuses.size).toBe(0);
    expect(reduce(state, { type: 'answered', id: lateId, answer: recorded() })).toBe(state);
  });

  it('uses no content of an answer that carries another viewer tag', () => {
    const state = answered(sending(), recorded('pending', 'B'));
    expect(viewOf(state)).toBe('loading');
    expect(state.statuses.size).toBe(0);
    expect(state.flow).toMatchObject({ at: 'choose', note: 'sessionChanged' });
    expect(listed(state, imports(), 'B')).toMatchObject({ epoch: 'B', sessions: 1 });
  });

  it('opens the new session at its own first page', () => {
    const second = listed(reduce(open(imports([], { hasMore: true })), { type: 'page', page: 2 }));
    const state = listed(reduce(second, { type: 'resume' }), imports([item('b-list')]), 'B');
    expect(viewOf(state)).toBe('loading');
    expect(state.reading).toMatchObject({ page: 1 });
  });

  it('forgets everything when the history is refused', () => {
    const state = listFailed(reduce(done(), { type: 'resume' }), 'refused');
    expect(viewOf(state)).toBe('refused');
    expect(state).toMatchObject({ epoch: null, scope: { list: null }, flow: { at: 'choose' } });
    expect(state.statuses.size).toBe(0);
  });
});

describe('B3: an unresolved submission', () => {
  it('has its own view after a renewal, never the one for an unsent list', () => {
    expect(viewOf(lost())).toBe('open');
    expect(viewOf(renewed())).toBe('reconfirm');
    expect(attemptOf(renewed())).toMatchObject({ key: 'key-1', unresolved: true });
  });

  it('is renewed only after its outcome was checked once', () => {
    const state = lost();
    expect(reduce(state, { type: 'renew' })).toBe(state);
    expect(reduce(asked(state), { type: 'renew' }).request).toMatchObject({ kind: 'renew' });
  });

  it.each<[string, ImportAnswer]>([
    ['format errors', format],
    ['a conflict', failed('conflict')],
    ['a refusal', failed('refused')],
    ['an invalid request', failed('invalid')],
    ['an unavailable check', failed('unavailable')],
    ['no answer', failed('lost')],
  ])('keeps its original request after a renewal with %s', (_name, answer) => {
    const state = answered(reduce(asked(), { type: 'renew' }), answer);
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ key: 'key-1', intent: 'intent-1', file: sheet });
    expect(reduce(state, { type: 'outcome' }).request).toMatchObject({ kind: 'outcome' });
  });

  it.each<FailureCode>(['conflict', 'invalid', 'refused', 'stale', 'unavailable', 'lost'])(
    'stays open when its repeated submission is answered with %s',
    code => {
      const state = answered(sending(renewed()), failed(code));
      expect(viewOf(state)).toBe('open');
      expect(attemptOf(state).unresolved).toBe(true);
    }
  );

  it('stays open when its renewed proof expires', () => {
    const state = reduce(renewed(), { type: 'expired', token: 'proof-2' });
    expect(viewOf(state)).toBe('open');
    expect(reduce(state, { type: 'renew' }).request).toMatchObject({ kind: 'renew' });
  });

  it('is not replaced by another file, entity, correction or check', () => {
    const state = lost(confirmable(imports([item('returned', 'rejected')])));
    const after = run(
      state,
      { type: 'chooseFile', file: other },
      { type: 'chooseEntity', entity: 'entity-2' },
      { type: 'correct', listId: 'returned' },
      { type: 'check' },
      { type: 'leave', confirmed: false }
    );
    expect(after).toBe(state);
  });

  it('is left only after a confirmation, and the history is read then', () => {
    const state = reduce(lost(), { type: 'leave', confirmed: true });
    expect(viewOf(state)).toBe('choose');
    expect(state.reading).toMatchObject({ page: 1 });
  });

  it('ends with the recorded result its outcome check finds', () => {
    const state = answered(reduce(lost(), { type: 'outcome' }), recorded('approved'));
    expect(viewOf(state)).toBe('done');
    expect(state.statuses.get('list-1')).toBe('approved');
  });

  it('says that it may be recorded when its assignment ends', () => {
    const state = listed(reduce(lost(), { type: 'resume' }), imports([], { entities: [] }));
    expect(viewOf(state)).toBe('noAssignment');
    expect(state.flow).toMatchObject({ note: 'openDropped' });
  });
});

describe('a first submission that was certainly refused', () => {
  it.each<[FailureCode, string]>([
    ['stale', 'expired'],
    ['unavailable', 'expired'],
    ['conflict', 'choose'],
    ['invalid', 'choose'],
    ['refused', 'choose'],
  ])('answers %s with the %s card', (code, view) => {
    const state = answered(sending(), failed(code));
    expect(viewOf(state)).toBe(view);
    expect(state.flow).toMatchObject({ note: code });
  });
});

describe('B4: one current status', () => {
  it('keeps no status in the result, and moves the shared one with the history', () => {
    const state = listed(reduce(done(), { type: 'resume' }), imports([item('list-1', 'rejected')]));
    expect(state.flow).toEqual(expect.objectContaining({ at: 'done', listIds: ['list-1'] }));
    expect(JSON.stringify(state.flow)).not.toContain('pending');
    expect(state.statuses.get('list-1')).toBe('rejected');
  });

  it('does not go back when an older answer arrives after a newer decision', () => {
    const inFlight = sending();
    const newer = listed(
      reduce(inFlight, { type: 'resume' }),
      imports([item('list-1', 'revoked')])
    );
    expect(answered(newer, recorded('approved')).statuses.get('list-1')).toBe('revoked');
  });
});

describe('H1: a correction used elsewhere', () => {
  const spent = imports([item('returned', 'rejected', { correctable: false })]);

  it('takes an unsent attempt with it', () => {
    const state = answered(correcting(), eligible());
    expect(attemptOf(state).predecessor?.listId).toBe('returned');
    const after = listed(reduce(state, { type: 'resume' }), spent);
    expect(after.flow).toMatchObject({
      at: 'choose',
      draft: { file: sheet, predecessor: null },
      note: 'correctionUsed',
    });
  });

  it('drops the check in flight that still carries it', () => {
    const state = correcting();
    const id = state.request!.id;
    const after = listed(reduce(state, { type: 'resume' }), spent);
    expect(after.request).toBeNull();
    expect(reduce(after, { type: 'answered', id, answer: eligible() })).toBe(after);
  });

  it('keeps an unresolved attempt with its original predecessor, for recovery only', () => {
    const state = renewed(asked(lost(answered(correcting(), eligible()))));
    const after = listed(reduce(state, { type: 'resume' }), spent);
    expect(viewOf(after)).toBe('open');
    expect(attemptOf(after).predecessor?.listId).toBe('returned');
    expect(reduce(after, { type: 'submit', verified: true })).toBe(after);
  });

  it('is not taken for used while another history page is shown', () => {
    const state = answered(correcting(), eligible());
    const paged = listed(reduce(state, { type: 'page', page: 2 }), imports([item('older')]));
    expect(viewOf(paged)).toBe('confirm');
    expect(attemptOf(paged).predecessor?.listId).toBe('returned');
  });
});

describe('after focus or resume', () => {
  it('conceals and suspends everything until the fresh history answers', () => {
    const state = reduce(confirmable(), { type: 'resume' });
    expect(isCardConcealed(state)).toBe(true);
    expect(reduce(state, { type: 'submit', verified: true })).toBe(state);
    const failedRead = listFailed(state, 'lost');
    expect(isCardConcealed(failedRead)).toBe(true);
    const fresh = listed(reduce(failedRead, { type: 'retry' }));
    expect(isCardConcealed(fresh)).toBe(false);
    expect(viewOf(fresh)).toBe('confirm');
  });

  it('keeps a file that is chosen while the dialog closes', () => {
    const state = run(open(), { type: 'resume' }, { type: 'chooseFile', file: sheet });
    expect(listed(state).flow).toMatchObject({ at: 'choose', draft: { file: sheet } });
  });

  it('removes a result missing from the complete history (replaced assignment)', () => {
    const state = listed(reduce(done(), { type: 'resume' }), imports());
    expect(state.epoch).toBe('A');
    expect(state.flow).toMatchObject({ at: 'choose', note: 'resultCleared' });
  });

  it.each<[string, ImportAnswer]>([
    ['an unknown outcome', unknown],
    ['a refusal', failed('refused')],
    ['no answer', failed('lost')],
  ])('re-reads a result outside the page and removes it after %s', (_name, answer) => {
    const page = imports([item('list-2')], { hasMore: true });
    const state = listed(reduce(done(), { type: 'resume' }), page);
    expect(state.request).toMatchObject({ kind: 'verify' });
    expect(isCardConcealed(state)).toBe(true);
    expect(answered(state, answer).flow).toMatchObject({ at: 'choose', note: 'resultCleared' });
  });

  it('restores a result outside the page from its fresh answer, without a focus move', () => {
    const page = imports([item('list-2')], { hasMore: true });
    const before = done();
    const state = answered(listed(reduce(before, { type: 'resume' }), page), recorded('approved'));
    expect(viewOf(state)).toBe('done');
    expect(isCardConcealed(state)).toBe(false);
    expect(state.statuses.get('list-1')).toBe('approved');
    expect(state.focus).toEqual(before.focus);
  });

  it('ignores every answer but the one to the newest read', () => {
    const first = reduce(open(), { type: 'resume' });
    const second = reduce(first, { type: 'resume' });
    const late: Event = {
      type: 'listed',
      id: first.reading!.id,
      answer: { status: 'listed', imports: imports([item('late')]), viewer: 'B' },
    };
    expect(reduce(second, late)).toBe(second);
  });
});
