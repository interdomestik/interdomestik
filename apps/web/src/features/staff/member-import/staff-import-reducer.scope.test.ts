import { checking } from './staff-import-reducer.test-support';
import { describe, expect, it } from 'vitest';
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
  fileOf,
  format,
  imports,
  item,
  listed,
  listFailed,
  lost,
  open,
  originalOf,
  recorded,
  renewed,
  run,
  sending,
  sheet,
} from './staff-import-reducer.test-support';
import { viewOf, type Event, type State } from './staff-import-state';

describe('B4: one current status', () => {
  it('keeps no status in the result, and moves the shared one with the history', () => {
    const state = listed(reduce(done(), { type: 'retry' }), imports([item('list-1', 'rejected')]));
    expect(state.flow).toEqual(expect.objectContaining({ at: 'done', listIds: ['list-1'] }));
    expect(JSON.stringify(state.flow)).not.toContain('pending');
    expect(state.statuses.get('list-1')).toBe('rejected');
  });

  it('does not go back when an older answer arrives after a newer decision', () => {
    const inFlight = sending();
    const newer = listed(
      reduce(inFlight, { type: 'page', page: 1 }),
      imports([item('list-1', 'revoked')])
    );
    const late = {
      type: 'answered',
      id: inFlight.request!.id,
      answer: recorded('approved'),
    } as const;
    expect(reduce(newer, late).statuses.get('list-1')).toBe('revoked');
  });
});

describe('H1: a correction used elsewhere', () => {
  const spent = imports([item('returned', 'rejected', { correctable: false })]);

  it('takes a checked file with it', () => {
    const state = answered(correcting(), eligible());
    expect(state.flow).toMatchObject({ source: { predecessor: { listId: 'returned' } } });
    const after = listed(reduce(state, { type: 'page', page: 1 }), spent);
    // The exact card: a subset match took `file: sheet` for a file that was gone.
    expect(after.flow).toEqual({
      at: 'choose',
      draft: { file: null, entity: 'entity-1', predecessor: null },
      note: 'correctionUsed',
    });
  });

  it('drops the check in flight that still carries it', () => {
    const state = correcting();
    const id = state.request!.id;
    const after = listed(reduce(state, { type: 'page', page: 1 }), spent);
    expect(after.request).toBeNull();
    expect(reduce(after, { type: 'answered', id, answer: eligible() })).toBe(after);
  });

  it('keeps an unresolved attempt with its original predecessor, for recovery only', () => {
    const state = renewed(asked(lost(answered(correcting(), eligible()))));
    const after = listed(reduce(state, { type: 'page', page: 1 }), spent);
    expect(viewOf(after)).toBe('open');
    expect(originalOf(after).predecessor).toBe('returned');
    expect(reduce(after, { type: 'submit', verified: true })).toBe(after);
  });

  it('is not confirmed by another history page, which ends its check', () => {
    const state = answered(correcting(), eligible());
    const paged = listed(reduce(state, { type: 'page', page: 2 }), imports([item('older')]));
    expect(paged.flow).toEqual({
      at: 'choose',
      draft: { file: null, entity: 'entity-1', predecessor: null },
      note: 'correctionUnconfirmed',
    });
    expect(reduce(paged, { type: 'submit', verified: true })).toBe(paged);
  });

  it('stays a correction when the fresh page still shows it', () => {
    const state = answered(correcting(), eligible());
    const fresh = imports([item('returned', 'rejected')]);
    const after = listed(reduce(state, { type: 'page', page: 1 }), fresh);
    expect(after.flow).toMatchObject({
      at: 'choose',
      draft: { predecessor: { listId: 'returned' } },
      note: 'checkCleared',
    });
  });
});

describe('after an explicit page change', () => {
  it.each<[string, () => State]>([
    ['a checked file', confirmable],
    ['format errors', () => answered(checking(chosen()), format)],
    ['a check in flight', () => checking(chosen())],
  ])('forgets %s, keeps the file, and starts nothing by itself', (_name, before) => {
    const id = before().request?.id ?? -1;
    // The browser reports two successive page changes.
    const gone = run(before(), { type: 'page', page: 1 }, { type: 'page', page: 1 });
    expect(viewOf(gone)).toBe('loading');
    // The loading card is not what a phone has to show: nothing moves before the form is back.
    expect(gone.focus).toEqual(before().focus);
    expect(reduce(gone, { type: 'answered', id, answer: eligible() })).toBe(gone);
    const failedRead = listFailed(gone, 'lost');
    expect(viewOf(failedRead)).toBe('error');
    const state = listed(reduce(failedRead, { type: 'retry' }));
    expect(state.flow).toMatchObject({
      at: 'choose',
      draft: { file: sheet, entity: 'entity-1' },
      note: 'checkCleared',
    });
    expect(fileOf(state)).toBe(sheet);
    // F14 section 3: the note stands above the form, so that card is shown from its start.
    const back = listed(gone);
    expect(back.flow).toMatchObject({ at: 'choose', note: 'checkCleared' });
    expect(back.focus).toEqual({ id: before().focus.id + 1, to: 'card' });
    expect(state.request).toBeNull();
    expect(reduce(state, { type: 'submit', verified: true })).toBe(state);
  });

  it('says nothing about a check when there was none', () => {
    const state = listed(reduce(chosen(), { type: 'page', page: 1 }));
    expect(state.flow).toMatchObject({ at: 'choose', draft: { file: sheet }, note: null });
    expect(fileOf(state)).toBe(sheet);
    // A return that ended nothing moves nothing.
    expect(state.focus).toEqual(chosen().focus);
  });

  it('keeps a file that is chosen while the dialog closes', () => {
    const state = run(
      open(),
      { type: 'page', page: 1 },
      { type: 'chooseFile', file: sheet, viewer: 'A', entity: 'entity-1', corrects: null }
    );
    expect(listed(state).flow).toMatchObject({ at: 'choose', draft: { file: sheet } });
    expect(fileOf(listed(state))).toBe(sheet);
  });

  it('forgets the file with its entity', () => {
    const other = imports([], { entities: [{ id: 'entity-2', name: 'Other' }] });
    const state = listed(reduce(confirmable(), { type: 'page', page: 1 }), other);
    expect(state.flow).toMatchObject({ draft: { file: null }, note: 'entityGone' });
  });

  it('clears a result, which the history still shows', () => {
    const state = listed(reduce(done(), { type: 'page', page: 1 }), imports([item('list-1')]));
    expect(state.flow).toMatchObject({ at: 'choose', draft: { file: null }, note: null });
    expect(state.scope.lists?.submissions).toHaveLength(1);
  });

  it('shows an open submission without content, with its outcome before a renewal', () => {
    const state = listed(reduce(renewed(), { type: 'page', page: 1 }));
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ shown: null, checked: false, proof: null, why: null });
    // Nothing is uploaded again by a return.
    expect(state.request).toBeNull();
    expect(reduce(state, { type: 'renew' })).toBe(state);
    expect(reduce(state, { type: 'submit', verified: true })).toBe(state);
    const checked = asked(state);
    expect(attemptOf(checked).shown).toBeNull();
    expect(attemptOf(renewed(checked)).shown).toMatchObject({ fileName: 'list.csv' });
    expect(originalOf(renewed(checked))).toEqual(originalOf(lost()));
  });

  it('is only told that a late answer came, and reads the history', () => {
    const before = sending();
    const state = listed(reduce(before, { type: 'page', page: 1 }));
    const rung = reduce(state, { type: 'answered', id: before.request!.id, answer: recorded() });
    expect(viewOf(rung)).toBe('open');
    expect(rung.statuses).toBe(state.statuses);
    expect(rung.reading).not.toBeNull();
  });

  it('keeps an open submission after a refused outcome check', () => {
    const refused = answered(reduce(lost(), { type: 'outcome' }), failed('refused'));
    expect(viewOf(refused)).toBe('loading');
    const state = listed(refused);
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ shown: null, checked: false, note: 'answerRefused' });
  });

  it.each<[string, () => State]>([
    ['in flight', sending],
    ['without an answer', lost],
    ['renewed', renewed],
  ])('keeps an open submission %s through a refused history, for its outcome', (_name, before) => {
    const refused = listFailed(reduce(before(), { type: 'page', page: 1 }), 'refused');
    expect(viewOf(refused)).toBe('refused');
    const state = listed(reduce(refused, { type: 'retry' }));
    // A fresh form would send the list a second time, and nobody would have asked about the first.
    expect(viewOf(state)).toBe('open');
    expect(attemptOf(state)).toMatchObject({ shown: null, checked: false });
    expect(originalOf(state)).toEqual(originalOf(lost()));
    const changed = listed(reduce(refused, { type: 'retry' }), imports(), 'B');
    expect(changed).toMatchObject({
      kept: null,
      owed: null,
      flow: { at: 'choose', note: 'sessionChanged' },
    });
  });

  it('ignores every answer but the one to the newest read', () => {
    const first = reduce(open(), { type: 'page', page: 1 });
    const second = reduce(first, { type: 'page', page: 1 });
    const late: Event = {
      type: 'listed',
      id: first.reading!.id,
      answer: { status: 'listed', lists: imports([item('late')]), viewer: 'B' },
    };
    expect(reduce(second, late)).toBe(second);
  });
});
