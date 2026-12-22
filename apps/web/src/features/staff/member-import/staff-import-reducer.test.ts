import { describe, expect, it } from 'vitest';
import type { FailureCode } from '@/components/membership/member-import-answers';
import type { ImportAnswer } from './staff-import-contract';
import { reduce } from './staff-import-reducer';
import {
  answered,
  asked,
  attemptOf,
  confirmable,
  correcting,
  done,
  failed,
  format,
  imports,
  item,
  listed,
  listFailed,
  lost,
  open,
  other,
  recorded,
  renewed,
  run,
  sending,
  sheet,
  unknown,
} from './staff-import-reducer.test-support';
import { initialState, isCardConcealed, viewOf } from './staff-import-state';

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
    const after = answered(reduce(asked(), { type: 'renew' }), answer);
    // A refusal hides it until the scope and the outcome were read again.
    const state = isCardConcealed(after) ? answered(listed(after), unknown) : after;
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
