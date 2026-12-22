import { describe, expect, it } from 'vitest';
import { reduce } from './staff-import-reducer';
import {
  answered,
  correcting,
  eligible,
  failed,
  fileOf,
  imports,
  item,
  listed,
  open,
  run,
  sheet,
} from './staff-import-reducer.test-support';
import { draftOf, type Event, type State } from './staff-import-state';

// A file is held together with the selection it was chosen for: the entity and the returned list.
const two = imports([], { entities: ['entity-1', 'entity-2'].map(id => ({ id, name: id })) });
const only = (id: string) => imports([], { entities: [{ id, name: id }] });
const file = (entity: string, corrects: string | null = null): Event => ({
  type: 'chooseFile',
  file: sheet,
  viewer: 'A',
  entity,
  corrects,
});
const entityOf = (state: State) => draftOf(state)?.entity;
const noteOf = (state: State) => (state.flow.at === 'choose' ? state.flow.note : undefined);
const checking = (state: State) => reduce(state, { type: 'check' });

describe('the entity of a selection', () => {
  it('is set by the history when it is the only assignment, and by the person otherwise', () => {
    expect(entityOf(open())).toBe('entity-1');
    expect(entityOf(open(two))).toBe('');
    expect(entityOf(reduce(open(two), { type: 'chooseEntity', entity: 'entity-2' }))).toBe(
      'entity-2'
    );
    // Check sends what the draft holds, and nothing while it holds no entity.
    expect(checking(reduce(open(two), file(''))).request).toBeNull();
    const sent = checking(reduce(open(), file('entity-1'))).request;
    expect(sent).toMatchObject({ kind: 'check', source: { entity: 'entity-1' } });
  });

  it('takes no file while none is set, at the form or while the history is read', () => {
    for (const entity of ['', 'entity-1']) {
      const refused = reduce(open(two), file(entity));
      expect(fileOf(refused)).toBeNull();
      expect(noteOf(refused)).toBe('fileNotTaken');
    }
    // R-02 on 416cf1c39: the file came during the read, and the history then left one assignment.
    const late = listed(run(open(two), { type: 'resume' }, file('')), only('entity-1'));
    expect(draftOf(late)).toEqual({ file: null, entity: 'entity-1', predecessor: null });
    expect(noteOf(late)).toBe('fileNotTaken');
    expect(checking(late).request).toBeNull();
    expect(noteOf(checking(late))).toBe('noFile');
  });

  it('ends the file when the history replaces the entity, through a check in flight too', () => {
    const chosen = reduce(open(two), { type: 'chooseEntity', entity: 'entity-1' });
    const held = reduce(chosen, file('entity-1'));
    expect(fileOf(held)).toBe(sheet);
    const check = checking(held);
    const moved = listed(reduce(check, { type: 'resume' }), only('entity-2'));
    expect(draftOf(moved)).toEqual({ file: null, entity: 'entity-2', predecessor: null });
    expect(noteOf(moved)).toBe('entityGone');
    expect(reduce(moved, { type: 'answered', id: check.request!.id, answer: eligible() })).toBe(
      moved
    );
    // The same when the first submission is refused after the history moved on.
    const sending = reduce(answered(check, eligible()), { type: 'submit', verified: true });
    const newer = listed(reduce(sending, { type: 'retry' }), only('entity-2'));
    const refused = answered(newer, failed('unavailable'));
    expect(draftOf(refused)).toEqual({ file: null, entity: 'entity-2', predecessor: null });
  });

  it('ends the file when the person chooses another entity, with a notice', () => {
    const held = run(open(two), { type: 'chooseEntity', entity: 'entity-1' }, file('entity-1'));
    const other = reduce(held, { type: 'chooseEntity', entity: 'entity-2' });
    expect(draftOf(other)).toEqual({ file: null, entity: 'entity-2', predecessor: null });
    expect(noteOf(other)).toBe('fileNotTaken');
    expect(checking(other).request).toBeNull();
    // The same entity again changes nothing of the selection, so the file stays.
    expect(fileOf(reduce(held, { type: 'chooseEntity', entity: 'entity-1' }))).toBe(sheet);
  });
});

describe('the correction of a selection', () => {
  const returned = imports([item('returned', 'rejected')]);

  it('ends the file when the person makes a new list of it, or a correction of a new list', () => {
    const correction = answered(correcting(), failed('lost'));
    expect(fileOf(correction)).toBe(sheet);
    const plain = reduce(correction, { type: 'cancelCorrection' });
    expect(draftOf(plain)).toEqual({ file: null, entity: 'entity-1', predecessor: null });
    expect(noteOf(plain)).toBe('fileNotTaken');
    const chosen = reduce(open(returned), file('entity-1'));
    const corrected = reduce(chosen, { type: 'correct', listId: 'returned' });
    expect(fileOf(corrected)).toBeNull();
    expect(draftOf(corrected)?.predecessor?.listId).toBe('returned');
    expect(noteOf(corrected)).toBe('fileNotTaken');
  });
});
