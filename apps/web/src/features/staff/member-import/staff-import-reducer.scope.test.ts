import type { FailureCode } from '@/components/membership/member-import-answers';
import { describe, expect, it } from 'vitest';
import type { ImportAnswer } from './staff-import-contract';
import { reduce } from './staff-import-reducer';
import {
  answered,
  asked,
  attemptOf,
  chosen,
  confirmable,
  correcting,
  done,
  eligible,
  failed,
  format,
  imports,
  item,
  listed,
  listFailed,
  lost,
  open,
  recorded,
  renewed,
  run,
  sending,
  sheet,
  unknown,
} from './staff-import-reducer.test-support';
import { isCardConcealed, viewOf, type Event } from './staff-import-state';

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
    // The entity list says nothing about the checked groups: the server renews them first.
    expect(fresh.request).toMatchObject({ kind: 'verify' });
    expect(isCardConcealed(fresh)).toBe(true);
    expect(reduce(fresh, { type: 'submit', verified: true })).toBe(fresh);
    const renewal = answered(fresh, eligible('proof-2'));
    expect(isCardConcealed(renewal)).toBe(false);
    expect(viewOf(renewal)).toBe('confirm');
    expect(renewal.flow).toMatchObject({ proof: { token: 'proof-2' } });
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

  it('starts a file check again only when its selection is confirmed', () => {
    const before = reduce(chosen(), { type: 'check' });
    const id = before.request!.id;
    // The browser reports one return as two resumes.
    const state = run(before, { type: 'resume' }, { type: 'resume' });
    expect(reduce(state, { type: 'answered', id, answer: eligible() })).toBe(state);
    expect(listed(state).request).toMatchObject({ kind: 'check', source: { file: sheet } });
    expect(listed(state, imports([], { entities: [] })).request).toBeNull();
  });

  it('confirms format errors by a new check', () => {
    const blocked = answered(reduce(chosen(), { type: 'check' }), format);
    const state = listed(reduce(blocked, { type: 'resume' }));
    expect(isCardConcealed(state)).toBe(true);
    expect(viewOf(answered(state, format))).toBe('blocked');
    expect(answered(state, failed('lost')).flow).toMatchObject({ at: 'choose', note: 'failed' });
  });

  it('does not show the answer to an earlier submission before the scope confirms it', () => {
    const inFlight = listed(reduce(sending(), { type: 'resume' }));
    const state = answered(inFlight, recorded());
    expect(isCardConcealed(state)).toBe(true);
    expect(listed(state).flow).toMatchObject({ at: 'choose', note: 'resultCleared' });
    expect(isCardConcealed(listed(state, imports([item('list-1')])))).toBe(false);
  });

  it.each<FailureCode>(['lost', 'unavailable'])(
    'keeps an unresolved submission hidden, not forgotten, while its outcome check is %s',
    code => {
      const state = answered(listed(reduce(renewed(), { type: 'resume' })), failed(code));
      expect(isCardConcealed(state)).toBe(true);
      expect(attemptOf(state).key).toBe('key-1');
      const again = listed(reduce(state, { type: 'retry' }));
      expect(again.request).toMatchObject({ kind: 'verify' });
      const open = answered(again, unknown);
      expect(viewOf(open)).toBe('open');
      expect(open.flow).toMatchObject({ proof: null, note: 'renewalEnded' });
    }
  );

  it('ends an unresolved submission whose outcome check is refused', () => {
    const state = answered(listed(reduce(asked(), { type: 'resume' })), failed('refused'));
    expect(state.flow).toMatchObject({ at: 'choose', draft: { file: null }, note: 'openDropped' });
    expect(isCardConcealed(state)).toBe(true);
    expect(listed(state).request).toBeNull();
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
