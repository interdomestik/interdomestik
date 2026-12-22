import type { FailureCode } from '@/components/membership/member-import-answers';
import { describe, expect, it } from 'vitest';
import type { ReviewAnswer, ReviewLists } from './review-contract';
import { reduce } from './review-reducer';
import {
  answered,
  asked,
  attemptOf,
  chosen,
  decided,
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
import { dialogOf, isCardConcealed, ownOf, queueOf, viewOf, type State } from './review-state';

const text = (state: State) => JSON.stringify({ ...state, statuses: [...state.statuses] });
const ownIn = (state: State) => (state.flow.at === 'done' ? ownOf(state, state.flow.item) : null);

describe('another session', () => {
  it.each<[string, () => State]>([
    ['an open dialog', chosen],
    ['a decision in flight', deciding],
    ['an open decision', renewed],
    ['a result', done],
  ])('forgets %s with the first list answer of the new viewer', (_name, before) => {
    const inFlight = before().request?.id;
    const state = resumed(before(), lists(), 'B');
    expect(state).toMatchObject({
      epoch: 'B',
      request: null,
      sessions: 1,
      flow: { at: 'queue', note: 'sessionChanged' },
    });
    expect(text(state)).not.toContain('duplicate');
    if (inFlight === undefined) return;
    expect(reduce(state, { type: 'answered', id: inFlight, answer: recorded() })).toBe(state);
  });

  it('uses no content of an answer that carries another viewer tag', () => {
    const state = answered(deciding(), recorded('rejected', 'rejected', 'B'));
    expect(viewOf(state)).toBe('loading');
    expect(state.statuses.size).toBe(0);
    expect(state.flow).toMatchObject({ at: 'queue', note: 'sessionChanged' });
  });

  it('opens at its own first pages', () => {
    const paged = listed(reduce(queue(), { type: 'page', pages: { historyPage: 2 } }));
    const state = resumed(paged, lists([item('b-list')]), 'B');
    expect(viewOf(state)).toBe('loading');
    expect(state.reading).toMatchObject({ pages: { pendingPage: 1, historyPage: 1 } });
  });
});

describe('after focus or resume', () => {
  it('conceals and suspends everything until the fresh lists answer', () => {
    const state = reduce(chosen(), { type: 'resume' });
    expect(isCardConcealed(state)).toBe(true);
    expect(reduce(state, { type: 'confirm' })).toBe(state);
    const failedRead = listFailed(state, 'lost');
    expect(isCardConcealed(failedRead)).toBe(true);
    // The retry is on the page, so no dialog may stand before it.
    expect(dialogOf(failedRead)).toBeNull();
    const fresh = listed(reduce(failedRead, { type: 'retry' }));
    expect(isCardConcealed(fresh)).toBe(false);
    expect(dialogOf(fresh)).toMatchObject({ draft: { reason: 'duplicate' }, sending: false });
  });

  it('sends no decision whose preparation it interrupted', () => {
    const before = preparing();
    const state = reduce(before, { type: 'resume' });
    expect(reduce(state, { type: 'answered', id: before.request!.id, answer: ready() })).toBe(
      state
    );
    expect(dialogOf(listed(state))).toMatchObject({ sending: false });
  });

  it('keeps a dispatched decision and its answer', () => {
    const state = resumed(deciding());
    expect(viewOf(answered(state, recorded()))).toBe('done');
  });

  it('removes a list that all the fresh pages no longer hold', () => {
    const empty = lists();
    expect(resumed(chosen(), empty).flow).toEqual({ at: 'queue', note: 'listGone' });
    expect(resumed(lost(), empty).flow).toEqual({ at: 'queue', note: 'openDropped' });
    expect(resumed(done(), empty).flow).toEqual({ at: 'queue', note: 'resultCleared' });
  });

  it('reads a list on another page again before it is shown', () => {
    const state = resumed(chosen(), elsewhere());
    expect(state.request).toMatchObject({ kind: 'verify' });
    expect(isCardConcealed(state)).toBe(true);
    const shown = answered(state, pending('view-2'));
    expect(shown.flow).toMatchObject({ at: 'detail', view: { token: 'view-2' }, draft: null });
    expect(shown.focus).toEqual(state.focus);
    expect(answered(state, failed('refused')).flow).toEqual({ at: 'queue', note: 'listGone' });
    expect(answered(state, decided()).flow).toMatchObject({ at: 'done', kind: 'decided' });
  });

  it.each<FailureCode>(['lost', 'unavailable'])(
    'keeps an open decision hidden, not forgotten, while its re-read is %s',
    code => {
      const state = answered(resumed(asked(), elsewhere()), failed(code));
      expect(isCardConcealed(state)).toBe(true);
      expect(attemptOf(state).key).toBe('key-1');
      const again = listed(reduce(state, { type: 'retry' }), elsewhere());
      expect(again.request).toMatchObject({ kind: 'verify' });
      const open = answered(again, unknown);
      expect(viewOf(open)).toBe('open');
      expect(reduce(open, { type: 'renew' }).request).toMatchObject({ kind: 'renew' });
    }
  );

  it.each<[string, () => ReviewLists]>([
    ['on this page', () => lists([item()])],
    ['on another page', elsewhere],
  ])('checks the outcome of an open decision %s before a renewal is usable', (_name, fresh) => {
    const state = resumed(renewed(), fresh());
    expect(state.request).toMatchObject({ kind: 'verify', shown: { at: 'attempt' } });
    expect(isCardConcealed(state)).toBe(true);
    expect(reduce(state, { type: 'reconfirm' })).toBe(state);
    const open = answered(state, unknown);
    expect(open.flow).toMatchObject({ at: 'attempt', proof: null, note: 'renewalEnded' });
    expect(reduce(open, { type: 'reconfirm' })).toBe(open);
  });

  it('hides the answer to an earlier decision until the lists confirm it', () => {
    const state = resumed(deciding());
    // The dialog names the list and the reason; it does not come back by itself.
    expect(dialogOf(state)).toBeNull();
    const after = answered(state, recorded());
    expect(isCardConcealed(after)).toBe(true);
    expect(listed(after, lists()).flow).toEqual({ at: 'queue', note: 'resultCleared' });
    const confirmed = listed(after, lists([], [past('rejected', own)]));
    expect(confirmed.flow).toMatchObject({ at: 'done', kind: 'recorded' });
  });

  it('opens a list again only when the fresh queue holds it', () => {
    const opening = reduce(queue(), { type: 'open', listId: 'list-1' });
    const twice = reduce(reduce(opening, { type: 'resume' }), { type: 'resume' });
    expect(twice.request).toBeNull();
    expect(listed(twice).request).toMatchObject({ kind: 'load', target: { listId: 'list-1' } });
    expect(listed(twice, elsewhere())).toMatchObject({ request: null, flow: { at: 'queue' } });
  });

  it('ends a dialog whose view expired during the interrupted preparation', () => {
    const expired = reduce(preparing(), { type: 'expired', token: 'view-1' });
    const state = resumed(expired);
    expect(dialogOf(state)).toBeNull();
    expect(viewOf(state)).toBe('expired');
  });

  it('does not move the focus when it settles an open decision', () => {
    const state = resumed(asked(), elsewhere());
    const after = answered(state, recorded());
    expect(viewOf(after)).toBe('done');
    expect(after.focus).toEqual(state.focus);
  });
});

describe('a replaced assignment under the same viewer tag', () => {
  const peerView = lists([], [past('rejected')]);

  it('removes a result whose receipt is no longer the actor’s to see', () => {
    expect(ownIn(done())).toEqual(own);
    const state = resumed(done(), peerView);
    expect(state.epoch).toBe('A');
    expect(state.flow).toEqual({ at: 'queue', note: 'resultCleared' });
    expect(text(state)).not.toContain('duplicate');
  });

  it.each<[string, ReviewAnswer]>([
    ['an unknown outcome', unknown],
    ['a refusal', failed('refused')],
    ['no answer', failed('lost')],
  ])('removes a result on another page after %s', (_name, answer) => {
    const state = answered(resumed(done(), elsewhere()), answer);
    expect(state.flow).toEqual({ at: 'queue', note: 'resultCleared' });
    expect(text(state)).not.toContain('duplicate');
  });

  it('ends an open decision with the terminal state, without its receipt or reason', () => {
    const state = resumed(renewed(), peerView);
    expect(state.flow).toMatchObject({ at: 'done', kind: 'decided' });
    expect(ownIn(state)).toBeNull();
    expect(text(state)).not.toContain('duplicate');
  });

  it('settles an open decision by the actor’s own receipt in the fresh history', () => {
    const state = resumed(renewed(), lists([], [past('rejected', own)]));
    expect(state.flow).toMatchObject({ at: 'done', kind: 'decided' });
    expect(ownIn(state)).toEqual(own);
  });

  it('shows a decided list without the receipt it had before', () => {
    const before = resumed(renewed(), lists([], [past('rejected', own)]));
    expect(ownIn(resumed(before, peerView))).toBeNull();
  });
});

describe('a lost scope', () => {
  it.each<[string, () => State]>([
    ['an open dialog', chosen],
    ['an open decision', renewed],
    ['a result', done],
  ])('leaves no list, reason or receipt of %s', (_name, before) => {
    const refused = listFailed(reduce(before(), { type: 'resume' }), 'refused');
    expect(viewOf(refused)).toBe('refused');
    expect(refused.epoch).toBeNull();
    const ended = resumed(before(), lists([], [], { assigned: false }));
    expect(viewOf(ended)).toBe('noDelegation');
    for (const state of [refused, ended]) {
      expect(text(state)).not.toContain('duplicate');
      expect(state.flow.at).toBe('queue');
    }
  });

  it('hides everything after a refused request until the lists confirm it', () => {
    for (const before of [
      reduce(queue(), { type: 'open', listId: 'list-1' }),
      preparing(),
      deciding(),
      reduce(lost(), { type: 'outcome' }),
    ]) {
      expect(isCardConcealed(answered(before, failed('refused')))).toBe(true);
    }
    const state = answered(reduce(lost(), { type: 'outcome' }), failed('refused'));
    expect(listed(state, lists()).flow).toEqual({ at: 'queue', note: 'openDropped' });
  });

  it('shows one list twice in one answer only as decided', () => {
    const state = resumed(detail(), lists([item()], [past()]));
    expect(queueOf(state)).toEqual([]);
    expect(state.flow).toMatchObject({ at: 'done', kind: 'decided' });
  });
});
