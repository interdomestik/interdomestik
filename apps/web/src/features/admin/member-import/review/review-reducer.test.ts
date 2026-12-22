import type { FailureCode } from '@/components/membership/member-import-answers';
import { describe, expect, it } from 'vitest';
import type { ReviewAnswer } from './review-contract';
import { reduce } from './review-reducer';
import {
  answered,
  asked,
  chosen,
  decided,
  deciding,
  detail,
  DUPLICATE,
  elsewhere,
  failed,
  item,
  listed,
  lists,
  lost,
  originalOf,
  own,
  past,
  pending,
  preparing,
  queue,
  ready,
  recorded,
  renewed,
  run,
  unknown,
} from './review-reducer.test-support';
import { dialogOf, initialState, queueOf, resultOf, viewOf } from './review-state';

describe('the ordinary journey', () => {
  it('goes from the queue to one recorded decision and reads the lists again', () => {
    expect(viewOf(initialState)).toBe('loading');
    expect(viewOf(queue())).toBe('queue');
    expect(viewOf(detail())).toBe('detail');
    expect(preparing().request).toMatchObject({
      kind: 'prepare',
      target: { entity: 'entity-1', listId: 'list-1' },
      decision: DUPLICATE,
      view: 'view-1',
    });
    const target = { entity: 'entity-1', listId: 'list-1' };
    expect(deciding().request).toMatchObject({ kind: 'write', proof: 'proof-1', first: target });
    const state = answered(deciding(), recorded());
    expect(viewOf(state)).toBe('done');
    expect(state.statuses.get('list-1')).toBe('rejected');
    expect(state.reading).toMatchObject({ pages: { pendingPage: 1, historyPage: 1 } });
    expect(queueOf(state)).toEqual([]);
  });

  it('sends nothing without a reason, and none of the other choice', () => {
    const open = reduce(detail(), { type: 'choose', choice: 'rejected' });
    expect(reduce(open, { type: 'confirm' })).toBe(open);
    const approve = reduce(detail(), { type: 'choose', choice: 'approved' });
    expect(reduce(approve, { type: 'reason', reason: 'duplicate' })).toBe(approve);
    expect(reduce(approve, { type: 'confirm' }).request).toMatchObject({
      decision: { choice: 'approved' },
    });
  });

  it.each(['changed', 'unavailable'] as const)('offers no approval on %s evidence', approval => {
    const state = detail(pending('view-1', approval));
    expect(reduce(state, { type: 'choose', choice: 'approved' })).toBe(state);
    expect(dialogOf(reduce(state, { type: 'choose', choice: 'rejected' }))).toMatchObject({
      draft: { choice: 'rejected' },
    });
  });

  it('returns the focus to the control that opened the dialog', () => {
    const state = reduce(chosen(), { type: 'dismiss' });
    expect(dialogOf(state)).toBeNull();
    expect(state.focus.to).toBe('return');
  });
});

describe('a double click', () => {
  it('changes nothing after the first one, in any step', () => {
    const opening = reduce(queue(), { type: 'open', listId: 'list-1' });
    expect(reduce(opening, { type: 'open', listId: 'list-1' })).toBe(opening);
    for (const state of [preparing(), deciding()]) {
      expect(run(state, { type: 'confirm' }, { type: 'dismiss' })).toBe(state);
    }
    const again = reduce(renewed(), { type: 'reconfirm' });
    expect(reduce(again, { type: 'reconfirm' })).toBe(again);
  });
});

describe('a decision that certainly recorded nothing', () => {
  it.each<[FailureCode, string]>([
    ['stale', 'refusedStale'],
    ['conflict', 'refusedConflict'],
    ['unavailable', 'refusedUnavailable'],
  ])('closes the old confirmation after %s and reads the list again', (code, note) => {
    for (const before of [preparing(), deciding()]) {
      const refused = answered(before, failed(code));
      expect(dialogOf(refused)).toBeNull();
      // A definite refusal forgets the lists too, so they are read before the list is loaded.
      const state = code === 'unavailable' ? refused : listed(refused);
      expect(state.request).toMatchObject({ kind: 'load', target: { listId: 'list-1' }, note });
      const fresh = answered(state, pending('view-2'));
      expect(fresh.flow).toMatchObject({ at: 'detail', draft: null, note });
    }
  });

  it('keeps the list when the preparation gets no answer', () => {
    const state = answered(preparing(), failed('lost'));
    expect(state.flow).toMatchObject({ at: 'detail', draft: null, note: 'notSent' });
    expect(state.request).toBeNull();
  });
});

describe('a stale view', () => {
  it('closes the open dialog with it and needs a new reading', () => {
    const state = reduce(chosen(), { type: 'expired', token: 'view-1' });
    expect(viewOf(state)).toBe('expired');
    expect(dialogOf(state)).toBeNull();
    expect(state.focus).toEqual(chosen().focus);
    expect(reduce(state, { type: 'choose', choice: 'rejected' })).toBe(state);
    expect(reduce(state, { type: 'reload' }).request).toMatchObject({ kind: 'load' });
  });

  it('does not interrupt a confirmation that was already given', () => {
    const state = reduce(preparing(), { type: 'expired', token: 'view-1' });
    expect(dialogOf(state)).toMatchObject({ sending: true });
    expect(answered(state, ready()).request).toMatchObject({ kind: 'write' });
  });

  it('ignores the timer of an earlier view', () => {
    const state = detail(pending('view-2'));
    expect(reduce(state, { type: 'expired', token: 'view-1' })).toBe(state);
  });
});

describe('a lost answer', () => {
  it('leaves the decision open, with its outcome first and renewal after one check', () => {
    const state = lost();
    expect(viewOf(state)).toBe('open');
    expect(reduce(state, { type: 'renew' })).toBe(state);
    expect(reduce(state, { type: 'outcome' }).request).toMatchObject({ kind: 'outcome' });
    expect(reduce(asked(), { type: 'renew' }).request).toMatchObject({ kind: 'renew' });
  });

  it('renews the original request and confirms exactly that again', () => {
    expect(viewOf(renewed())).toBe('reconfirm');
    const state = reduce(renewed(), { type: 'reconfirm' });
    expect(state.request).toMatchObject({ kind: 'write', proof: 'proof-2', first: null });
    expect(originalOf(state)).toEqual({
      target: { entity: 'entity-1', listId: 'list-1' },
      decision: DUPLICATE,
      key: 'key-1',
      intent: 'intent-1',
    });
  });

  it.each<[string, ReviewAnswer]>([
    ['a conflict', failed('conflict')],
    ['a refusal', failed('refused')],
    ['an invalid request', failed('invalid')],
    ['a stale proof', failed('stale')],
    ['an unavailable check', failed('unavailable')],
    ['no answer', failed('lost')],
  ])('stays open after %s to any later request', (_name, answer) => {
    const later = [
      reduce(lost(), { type: 'outcome' }),
      reduce(asked(), { type: 'renew' }),
      reduce(renewed(), { type: 'reconfirm' }),
    ];
    for (const before of later) {
      const after = answered(before, answer);
      // A definite refusal reads the lists first, and the decision comes back without its content.
      const state = after.scope.lists ? after : listed(after, elsewhere());
      expect(viewOf(state)).toBe('open');
      expect(originalOf(state)).toMatchObject({ key: 'key-1', decision: DUPLICATE });
    }
  });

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

  it('ends with the receipt that an outcome check or a renewal finds', () => {
    for (const before of [reduce(lost(), { type: 'outcome' }), reduce(asked(), { type: 'renew' })])
      expect(viewOf(answered(before, recorded()))).toBe('done');
  });

  it('is left only after a confirmation, and the lists are read then', () => {
    expect(reduce(lost(), { type: 'leave', confirmed: false })).toEqual(lost());
    const state = reduce(lost(), { type: 'leave', confirmed: true });
    expect(viewOf(state)).toBe('queue');
    expect(state.reading).not.toBeNull();
  });
});

describe('a list that is decided meanwhile', () => {
  it('ends an open dialog when the fresh lists show it', () => {
    const state = listed(reduce(chosen(), { type: 'page', pages: {} }), lists([], [past()]));
    expect(dialogOf(state)).toBeNull();
    expect(state.flow).toMatchObject({ at: 'done', kind: 'decided' });
    expect(state.focus).toEqual(chosen().focus);
  });

  it('ends a confirmation in preparation, and its late answer sends nothing', () => {
    const before = preparing();
    const id = before.request!.id;
    const state = listed(reduce(before, { type: 'page', pages: {} }), lists([], [past()]));
    expect(state.request).toBeNull();
    expect(reduce(state, { type: 'answered', id, answer: ready() })).toBe(state);
  });

  it('is shown when the list is opened or prepared too late', () => {
    const opening = reduce(queue(), { type: 'open', listId: 'list-1' });
    for (const before of [opening, preparing()]) {
      const state = answered(before, decided());
      expect(state.flow).toMatchObject({ at: 'done', kind: 'decided', item: { own: null } });
    }
  });

  // An already decided list answers the decision `unknown`, and so does its outcome check.
  it('ends an unconfirmed decision with the renewal that returns its terminal state', () => {
    expect(viewOf(asked())).toBe('open');
    const state = answered(reduce(asked(), { type: 'renew' }), decided());
    expect(state.flow).toMatchObject({ at: 'done', kind: 'decided' });
    // Whose decision it is comes only with the lists.
    expect(state.reading).not.toBeNull();
    expect(JSON.stringify(state.flow)).not.toContain('duplicate');
    const shown = listed(state, lists([], [past('rejected', own)]));
    expect(shown.flow).toMatchObject({ kind: 'decided' });
    expect(shown.flow.at === 'done' && resultOf(shown, shown.flow)?.own).toEqual(own);
  });
});

describe('a late answer', () => {
  it('ignores every answer but the one to the current request', () => {
    const before = preparing();
    const id = before.request!.id;
    const state = answered(before, ready());
    expect(reduce(state, { type: 'answered', id, answer: decided() })).toBe(state);
  });

  it('never moves a status back or a decided list into the queue', () => {
    const state = answered(deciding(), recorded('revoked', 'approved'));
    const late = listed(state, lists([item()], [past('approved', null, 'list-3')]));
    expect(late.statuses.get('list-1')).toBe('revoked');
    expect(queueOf(late)).toEqual([]);
  });

  it('opens no list that the fresh history shows as decided', () => {
    const opening = reduce(queue(), { type: 'open', listId: 'list-1' });
    const newer = listed(reduce(opening, { type: 'page', pages: {} }), lists([], [past()]));
    expect(viewOf(newer)).toBe('done');
    expect(newer.request).toBeNull();
    // The answer of the interrupted opening comes after all, and still says that the list waits.
    const late = reduce(newer, { type: 'answered', id: opening.request!.id, answer: pending() });
    expect(late).toBe(newer);
    expect(queueOf(late)).toEqual([]);
  });

  it('reports an unknown outcome as open, never as nothing recorded', () => {
    expect(viewOf(answered(deciding(), unknown))).toBe('open');
  });
});
