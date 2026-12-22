import { describe, expect, it } from 'vitest';
import type { FailureCode } from '@/components/membership/member-import-answers';
import type { ImportAnswer } from './staff-import-contract';
import { reduce } from './staff-import-reducer';
import {
  again,
  answered,
  asked,
  attemptOf,
  chosen,
  confirmable,
  correcting,
  done,
  eligible,
  failed,
  fileOf,
  format,
  imports,
  item,
  listed,
  listFailed,
  lost,
  open,
  originalOf,
  other,
  recorded,
  renewed,
  run,
  sending,
  sheet,
  unknown,
} from './staff-import-reducer.test-support';
import { initialState, viewOf, type Event, type State } from './staff-import-state';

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
    expect(result.reading).toMatchObject({ pages: 1 });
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

  it('goes back to the selection when an unsent preview expires, without moving the focus', () => {
    const state = confirmable();
    const stale = reduce(state, { type: 'expired', token: 'proof-1' });
    expect(stale.flow).toMatchObject({ at: 'choose', draft: { file: sheet }, note: 'stale' });
    expect(fileOf(stale)).toBe(sheet);
    expect(stale.focus).toEqual(state.focus);
    expect(reduce(renewed(), { type: 'expired', token: 'proof-1' })).toEqual(renewed());
  });
});

describe('B2: another session', () => {
  it('forgets everything on the first history answer with another viewer tag', () => {
    const inFlight = sending();
    const lateId = inFlight.request!.id;
    const changed = listed(reduce(inFlight, { type: 'resume' }), imports(), 'B');
    // The first answer only shows that the session changed; its history is read for the new one.
    expect(viewOf(changed)).toBe('loading');
    const state = listed(changed, imports(), 'B');
    expect(state).toMatchObject({
      viewer: 'B',
      kept: null,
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
    expect(listed(state, imports(), 'B')).toMatchObject({ viewer: 'B', sessions: 1 });
  });

  it('opens the new session at its own first page', () => {
    const second = listed(reduce(open(imports([], { hasMore: true })), { type: 'page', page: 2 }));
    const state = listed(reduce(second, { type: 'resume' }), imports([item('b-list')]), 'B');
    expect(viewOf(state)).toBe('loading');
    expect(state.reading).toMatchObject({ pages: 1 });
  });

  it('forgets everything when the history is refused', () => {
    const state = listFailed(reduce(done(), { type: 'resume' }), 'refused');
    expect(viewOf(state)).toBe('refused');
    expect(state).toMatchObject({
      kept: null,
      scope: { lists: null },
      flow: { at: 'choose' },
    });
    expect(state.statuses.size).toBe(0);
  });

  it.each<[string, () => State, Event | null]>([
    ['the note of a checked file', confirmable, null],
    ['the note of a refused check', () => answered(sending(), failed('conflict')), null],
    [
      'a file chosen meanwhile',
      open,
      { type: 'chooseFile', file: sheet, viewer: 'A', entity: 'entity-1', corrects: null },
    ],
  ])('takes %s to no other session after a refused history', (_name, before, meanwhile) => {
    const refused = listFailed(reduce(before(), { type: 'resume' }), 'refused');
    const state = reduce(meanwhile ? reduce(refused, meanwhile) : refused, { type: 'resume' });
    const changed = listed(state, imports(), 'B');
    // The shell still shows the earlier session, so it is read again too.
    expect(changed).toMatchObject({ sessions: 1, scope: { lists: null } });
    expect(listed(changed, imports(), 'B').flow).toMatchObject({
      at: 'choose',
      draft: { file: null },
      note: 'sessionChanged',
    });
  });
});

describe('B3: an unresolved submission', () => {
  it('has its own view after a renewal, never the one for an unsent list', () => {
    expect(viewOf(lost())).toBe('open');
    expect(viewOf(renewed())).toBe('reconfirm');
    expect(originalOf(renewed())).toMatchObject({ key: 'key-1' });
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
    const after = answered(reduce(asked(), { type: 'renew' }), answer);
    // A definite refusal reads the history first, and the attempt comes back without its content.
    const state = after.scope.lists ? after : listed(after);
    expect(viewOf(state)).toBe('open');
    expect(originalOf(state)).toMatchObject({ key: 'key-1', intent: 'intent-1', file: sheet });
    expect(originalOf(state).file).toBe(sheet);
    expect(reduce(state, { type: 'outcome' }).request).toMatchObject({ kind: 'outcome' });
  });

  it.each<FailureCode>(['conflict', 'invalid', 'refused', 'stale', 'unavailable', 'lost'])(
    'stays open when its repeated submission is answered with %s',
    code => {
      const after = answered(sending(renewed()), failed(code));
      const state = after.scope.lists ? after : listed(after);
      expect(viewOf(state)).toBe('open');
      expect(originalOf(state)).toMatchObject({ key: 'key-1' });
      // Finding 5 of R-03: every dispatch needs its own outcome check before the next renewal.
      expect(reduce(state, { type: 'renew' })).toBe(state);
    }
  );

  it.each<FailureCode>(['lost', 'unavailable', 'invalid'])(
    'is not renewed after an outcome check that answered %s',
    code => {
      const state = answered(reduce(lost(), { type: 'outcome' }), failed(code));
      expect(viewOf(state)).toBe('open');
      expect(reduce(state, { type: 'renew' })).toBe(state);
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
      { type: 'chooseFile', file: other, viewer: 'A', entity: 'entity-1', corrects: null },
      { type: 'chooseEntity', entity: 'entity-2' },
      { type: 'correct', listId: 'returned' },
      { type: 'check' },
      { type: 'leave', confirmed: false }
    );
    expect(after).toBe(state);
  });

  // Round 5: an answer on its way when a newer history comes brings no content and no permission.
  it('takes no check that answers after a newer history', () => {
    const checking = reduce(chosen(), { type: 'check' });
    const newer = listed(reduce(checking, { type: 'retry' }));
    expect(newer.request).toBe(checking.request);
    const overtaken = answered(newer, eligible());
    expect(overtaken.request).toBeNull();
    expect(overtaken.flow).toMatchObject({ at: 'choose', note: 'checkCleared' });
    expect(fileOf(overtaken)).toBe(sheet);
    expect(reduce(overtaken, { type: 'submit', verified: true })).toBe(overtaken);
    // The same for a result: it is not shown from an answer that the history has overtaken.
    expect(viewOf(answered(newer, recorded()))).toBe('choose');
  });

  it('gives no renewal and counts no check that answers after a newer history', () => {
    const renewing = reduce(asked(), { type: 'renew' });
    const newer = listed(reduce(renewing, { type: 'retry' }));
    const overtaken = answered(newer, again());
    expect(viewOf(overtaken)).toBe('open');
    expect(attemptOf(overtaken)).toMatchObject({ shown: null, proof: null, note: 'renewalEnded' });
    const asking = reduce(lost(), { type: 'outcome' });
    const unchecked = answered(listed(reduce(asking, { type: 'retry' })), unknown);
    expect(attemptOf(unchecked).checked).toBe(false);
    // An outcome still ends it, but its card comes only with the history that is read then.
    const found = answered(listed(reduce(asking, { type: 'retry' })), recorded());
    expect(found.owed).toBeNull();
    expect(found.flow).toMatchObject({ at: 'choose', note: 'resultCleared' });
    expect(found.reading).not.toBeNull();
  });

  // Found by the generated walk: an entity could be chosen that the history does not list.
  it('takes no entity that the fresh history does not list, and none before it is read', () => {
    const two = imports([], { entities: ['entity-1', 'entity-2'].map(id => ({ id, name: id })) });
    expect(reduce(initialState, { type: 'chooseEntity', entity: 'entity-1' })).toBe(initialState);
    expect(reduce(open(two), { type: 'chooseEntity', entity: 'entity-3' })).toEqual(open(two));
    const chosen = reduce(open(two), { type: 'chooseEntity', entity: 'entity-2' });
    expect(chosen.flow).toMatchObject({ at: 'choose', draft: { entity: 'entity-2' } });
  });

  it('is left only after a confirmation, and the history is read then', () => {
    const state = reduce(lost(), { type: 'leave', confirmed: true });
    expect(viewOf(state)).toBe('choose');
    expect(state.reading).toMatchObject({ pages: 1 });
  });

  it('ends with the recorded result its outcome check finds', () => {
    const state = answered(reduce(lost(), { type: 'outcome' }), recorded('approved'));
    expect(viewOf(state)).toBe('done');
    expect(state.statuses.get('list-1')).toBe('approved');
  });

  // B3 of R-02: the end of the assignment ended the duty too, and a second submission could follow.
  it('stays open when its assignment ends, and says that it may be recorded', () => {
    const state = listed(reduce(lost(), { type: 'resume' }), imports([], { entities: [] }));
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ note: 'openDropped', shown: null, checked: false });
    expect(originalOf(state)).toEqual(originalOf(lost()));
    // The assignment comes back for the same person: still the same submission, and no new one.
    const back = listed(reduce(state, { type: 'resume' }));
    expect(viewOf(back)).toBe('open');
    expect(originalOf(back)).toEqual(originalOf(lost()));
    const tried = run(
      back,
      { type: 'chooseFile', file: other, viewer: 'A', entity: 'entity-1', corrects: null },
      { type: 'check' },
      { type: 'submit', verified: true }
    );
    expect(tried).toBe(back);
    expect(reduce(back, { type: 'outcome' }).request).toMatchObject({ kind: 'outcome' });
  });
});

describe('a first submission that was certainly refused', () => {
  it.each<[FailureCode, File | null]>([
    ['stale', sheet],
    ['unavailable', sheet],
    ['refused', sheet],
    ['conflict', null],
    ['invalid', null],
  ])('goes back to the selection after %s, and says why', (code, file) => {
    const after = answered(sending(), failed(code));
    const state = after.scope.lists ? after : listed(after);
    expect(state.flow).toMatchObject({ at: 'choose', draft: { file }, note: code });
    expect(fileOf(state)).toBe(file);
    expect(state).toMatchObject({ request: null, kept: null });
  });
});
