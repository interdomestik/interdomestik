import { describe, expect, it } from 'vitest';
import type { ReviewLists } from './review-contract';
import { reduce } from './review-reducer';
import {
  answered,
  asked,
  attemptOf,
  chosen,
  deciding,
  detail,
  done,
  elsewhere,
  failed,
  item,
  listed,
  listFailed,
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
  resumed,
  unknown,
} from './review-reducer.test-support';
import { dialogOf, queueOf, resultOf, viewOf, type State } from './review-state';

// What a return, a page change, a refusal and another session leave. The generated walk checks that
// nothing earlier is shown; these cases name what the person gets instead.
const text = (state: State) => JSON.stringify({ ...state, statuses: [...state.statuses] });
const ownIn = (state: State) =>
  state.flow.at === 'done' ? resultOf(state, state.flow)?.own : null;
const DETAILS: [string, () => State][] = [
  ['an open dialog', chosen],
  ['a decision in flight', deciding],
  ['an open decision', renewed],
  ['a result', done],
];

describe('another session', () => {
  it.each(DETAILS)('forgets %s with the first list answer of the new viewer', (_name, before) => {
    const inFlight = before().request?.id;
    const changed = resumed(before(), lists([item()]), 'B');
    // The first answer only shows that the session changed; its lists are read for the new one.
    expect(viewOf(changed)).toBe('loading');
    expect(changed.reading).toMatchObject({ pages: { pendingPage: 1, historyPage: 1 } });
    const state = listed(changed, lists([item()]), 'B');
    expect(state).toMatchObject({
      viewer: 'B',
      kept: null,
      request: null,
      sessions: 1,
      flow: { at: 'queue', note: 'sessionChanged' },
    });
    expect(text(state)).not.toContain('duplicate');
    if (inFlight === undefined) return;
    expect(reduce(state, { type: 'answered', id: inFlight, answer: recorded() })).toBe(state);
  });

  it('opens at its own first pages', () => {
    const paged = listed(reduce(queue(), { type: 'page', pages: { historyPage: 2 } }));
    const state = resumed(paged, lists([item('b-list')]), 'B');
    expect(viewOf(state)).toBe('loading');
    expect(state.reading).toMatchObject({ pages: { pendingPage: 1, historyPage: 1 } });
  });

  it('uses no content of an answer that carries another viewer tag', () => {
    const state = answered(deciding(), recorded('rejected', 'rejected', 'B'));
    expect(viewOf(state)).toBe('loading');
    expect(state.statuses.size).toBe(0);
    expect(state.flow).toMatchObject({ at: 'queue', note: 'sessionChanged' });
  });
});

describe('a return', () => {
  it('forgets the evidence, the choice and the dialog, and loads the list again', () => {
    const gone = reduce(chosen(), { type: 'page', pages: {} });
    expect(viewOf(gone)).toBe('loading');
    expect(dialogOf(gone)).toBeNull();
    expect(text(gone)).not.toContain('duplicate');
    const loading = listed(gone);
    expect(loading.request).toMatchObject({ kind: 'load', target: { listId: 'list-1' } });
    const state = answered(loading, pending('view-2'));
    expect(state.flow).toMatchObject({ at: 'detail', view: { token: 'view-2' }, draft: null });
    expect(state.focus).toEqual(chosen().focus);
  });

  it('keeps the list through a failed read and a retry', () => {
    const state = listFailed(reduce(chosen(), { type: 'page', pages: {} }), 'lost');
    expect(viewOf(state)).toBe('error');
    expect(listed(reduce(state, { type: 'retry' })).request).toMatchObject({ kind: 'load' });
  });

  it('also loads a list that is on no fresh page, and says when it is gone', () => {
    const state = resumed(chosen(), elsewhere());
    expect(state.request).toMatchObject({ kind: 'load' });
    const gone = answered(state, failed('refused'));
    expect(gone.flow).toEqual({ at: 'queue', note: 'listGone' });
    // A list that cannot be loaded is not asked for in a circle.
    expect(listed(gone).request).toBeNull();
  });

  it('starts again an opening that it interrupted, also when it comes twice', () => {
    const opening = reduce(queue(), { type: 'open', listId: 'list-1' });
    const twice = reduce(reduce(opening, { type: 'page', pages: {} }), { type: 'page', pages: {} });
    expect(twice.request).toBeNull();
    expect(listed(twice).request).toMatchObject({ kind: 'load', target: { listId: 'list-1' } });
  });

  it('keeps the reason for a reading that it interrupts', () => {
    const refused = answered(preparing(), failed('stale'));
    const state = answered(resumed(refused), pending());
    expect(state.flow).toMatchObject({ at: 'detail', note: 'refusedStale' });
  });

  it('sends no decision whose preparation it interrupted', () => {
    const before = preparing();
    const state = reduce(before, { type: 'page', pages: {} });
    expect(reduce(state, { type: 'answered', id: before.request!.id, answer: ready() })).toBe(
      state
    );
  });

  it('clears a result, which the history still shows', () => {
    const state = resumed(done(), lists([], [past('rejected', own)]));
    expect(viewOf(state)).toBe('queue');
    expect(state.scope.lists?.history).toHaveLength(1);
  });
});

describe('an open decision after a return', () => {
  it.each<[string, () => ReviewLists]>([
    ['on this page', () => lists([item()])],
    ['on another page', elsewhere],
  ])('is shown without content %s, with its outcome before a renewal', (_name, fresh) => {
    const state = resumed(renewed(), fresh());
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ shown: null, checked: false, proof: null });
    expect(text(state)).not.toContain('duplicate');
    expect(state.request).toBeNull();
    for (const type of ['renew', 'reconfirm'] as const) expect(reduce(state, { type })).toBe(state);
    const checked = answered(reduce(state, { type: 'outcome' }), unknown);
    // Finding 2: `unknown` says nothing about the list, so the content stays away.
    expect(text(checked)).not.toContain('duplicate');
    const again = answered(reduce(checked, { type: 'renew' }), ready('proof-3'));
    expect(attemptOf(again).shown).toMatchObject({ decision: { reason: 'duplicate' } });
    expect(originalOf(again)).toEqual(originalOf(lost()));
  });

  it('is only told that a late answer came, and reads the lists', () => {
    const before = deciding();
    const id = before.request!.id;
    const state = resumed(before, elsewhere());
    const rung = reduce(state, { type: 'answered', id, answer: recorded() });
    expect(viewOf(rung)).toBe('open');
    expect(rung.statuses).toBe(state.statuses);
    expect(rung.reading).not.toBeNull();
    const settled = listed(rung, lists([], [past('rejected', own)]));
    expect(settled.flow).toMatchObject({ at: 'done', kind: 'decided' });
    expect(ownIn(settled)).toEqual(own);
  });

  it('ends with the terminal state in the fresh history, and its own receipt if there is one', () => {
    expect(ownIn(resumed(renewed(), lists([], [past('rejected', own)])))).toEqual(own);
    const peer = resumed(renewed(), lists([], [past('rejected')]));
    expect(peer.flow).toMatchObject({ at: 'done', kind: 'decided' });
    expect(ownIn(peer)).toBeNull();
    expect(text(peer)).not.toContain('duplicate');
  });

  it('ends with a receipt found without content, whose facts the lists bring', () => {
    const state = reduce(resumed(asked(), elsewhere()), { type: 'outcome' });
    const found = answered(state, recorded());
    expect(found.flow).toEqual({ at: 'done', kind: 'recorded', listId: 'list-1', item: null });
    expect(ownIn(listed(found, lists([], [past('rejected', own)])))).toEqual(own);
  });

  it('stays after a refused check, and is left only by the person', () => {
    const refused = answered(reduce(lost(), { type: 'outcome' }), failed('refused'));
    const state = listed(refused, lists());
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ note: 'answerRefused' });
    expect(viewOf(reduce(state, { type: 'leave', confirmed: true }))).toBe('queue');
  });
});

describe('a lost scope', () => {
  it.each(DETAILS)('leaves no list, reason or receipt of %s', (_name, before) => {
    const refused = listFailed(reduce(before(), { type: 'page', pages: {} }), 'refused');
    expect(viewOf(refused)).toBe('refused');
    // Only an open decision outlives it, sealed: see the cases below.
    expect(refused.kept).toBeNull();
    const ended = resumed(before(), lists([], [], { assigned: false }));
    expect(viewOf(ended)).toBe(before().owed ? 'open' : 'noDelegation');
    for (const state of [refused, ended]) {
      expect(text(state)).not.toContain('duplicate');
      expect(state.flow.at).toBe('queue');
    }
  });

  it.each<[string, () => State]>([
    ['in flight', deciding],
    ['without an answer', lost],
    ['renewed', renewed],
  ])('keeps an open decision %s through a refused read, for its outcome', (_name, before) => {
    const refused = listFailed(reduce(before(), { type: 'page', pages: {} }), 'refused');
    expect(viewOf(refused)).toBe('refused');
    const state = listed(reduce(refused, { type: 'retry' }));
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ shown: null, checked: false });
    expect(originalOf(state)).toEqual(originalOf(lost()));
    const changed = listed(reduce(refused, { type: 'retry' }), lists([item()]), 'B');
    expect(changed).toMatchObject({
      kept: null,
      owed: null,
      flow: { at: 'queue', note: 'sessionChanged' },
    });
  });

  it('tells no other session what the refused one was told', () => {
    const stale = answered(preparing(), failed('stale'));
    const refused = listFailed(stale, 'refused');
    const changed = resumed(refused, lists([item()]), 'B');
    // The shell still shows the earlier session, so it is read again too.
    expect(changed).toMatchObject({ sessions: 1, scope: { lists: null } });
    expect(listed(changed, lists([item()]), 'B').flow).toEqual({
      at: 'queue',
      note: 'sessionChanged',
    });
  });

  // B3 of R-02: the end of the delegation ended the duty too, and a second decision could follow.
  it('keeps an open decision when the delegation ended, and says that it may be recorded', () => {
    const state = resumed(lost(), lists([], [], { assigned: false }));
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ note: 'openDropped', shown: null, checked: false });
    // The delegation comes back for the same person: still the same decision, and no new one.
    const back = resumed(state, lists([item()]));
    expect(viewOf(back)).toBe('open');
    expect(attemptOf(back).note).toBeNull();
    expect(originalOf(back)).toEqual(originalOf(lost()));
    expect(reduce(back, { type: 'open', listId: 'list-1' })).toBe(back);
    expect(reduce(back, { type: 'outcome' }).request).toMatchObject({ kind: 'outcome' });
  });

  // Found by the generated walk: an open view of the evidence survived lists that no longer show it.
  it('reads an open list again by its id when the fresh lists do not show it as waiting', () => {
    const state = listed(reduce(detail(), { type: 'retry' }), lists([item('list-2')]));
    expect(state.flow).toEqual({ at: 'queue', note: null });
    expect(state.request).toMatchObject({ kind: 'load', target: { listId: 'list-1' } });
    expect(text(state)).not.toContain('receipt');
    const shown = listed(reduce(detail(), { type: 'retry' }), lists([item()]));
    expect(viewOf(shown)).toBe('detail');
  });

  // Round 5: an answer on its way when newer lists come brings no content and no permission.
  it('opens a list again when newer lists came while it was opening', () => {
    const opening = reduce(queue(), { type: 'open', listId: 'list-1' });
    const newer = listed(reduce(opening, { type: 'retry' }), lists([item()]));
    expect(newer.request).toBe(opening.request);
    const overtaken = answered(newer, pending());
    expect(overtaken.flow).toEqual({ at: 'queue', note: null });
    expect(overtaken.request).toMatchObject({ kind: 'load', after: newer.listNo });
    expect(overtaken.request!.id).toBeGreaterThan(opening.request!.id);
    expect(text(overtaken)).not.toContain('receipt');
    expect(viewOf(answered(overtaken, pending()))).toBe('detail');
  });

  it('sends no decision that was prepared before newer lists', () => {
    const newer = listed(reduce(preparing(), { type: 'retry' }), lists([item()]));
    expect(newer.request).toMatchObject({ kind: 'prepare' });
    const overtaken = answered(newer, ready());
    expect(overtaken.request).toBeNull();
    expect(overtaken.owed).toBeNull();
    expect(overtaken.flow).toMatchObject({ at: 'detail', draft: null, note: 'notSent' });
    // A refusal brings nothing that newer lists could contradict, and is told as it is.
    expect(viewOf(answered(newer, failed('stale')))).toBe('loading');
  });

  it('shows one list twice in one answer only as decided', () => {
    const state = resumed(detail(), lists([item()], [past()]));
    expect(queueOf(state)).toEqual([]);
    expect(state.flow).toMatchObject({ at: 'done', kind: 'decided' });
  });
});
