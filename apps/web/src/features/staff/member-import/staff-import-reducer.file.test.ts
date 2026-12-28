import { checking } from './staff-import-reducer.test-support';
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
  listFailed,
  lost,
  open,
  recorded,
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
    const late = listed(run(open(two), { type: 'page', page: 1 }, file('')), only('entity-1'));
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
    const moved = listed(reduce(check, { type: 'page', page: 1 }), only('entity-2'));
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

// R-02 on c1bebbcd2, point 5: the card after an open submission forgot its only entity, and a
// refresh that failed as unavailable left it so until a retry.
describe('the only entity after an open submission', () => {
  it.each([
    ['was left', () => reduce(lost(), { type: 'leave', confirmed: true })],
    [
      'ended with an answer that a newer history has overtaken',
      () =>
        answered(
          listed(run(lost(), { type: 'outcome' }, { type: 'retry' }), imports()),
          recorded()
        ),
    ],
  ])('stays when it %s, also when the refresh fails', (_name, ended) => {
    const reading = ended();
    expect(reading.owed).toBeNull();
    expect(reading.scope.read).toBe('refreshing');
    expect(entityOf(reading)).toBe('entity-1');
    const failedRead = listFailed(reading, 'unavailable');
    expect(failedRead.scope.read).toBe('failed');
    expect(draftOf(failedRead)).toEqual({ file: null, entity: 'entity-1', predecessor: null });
    // The field takes a file, and it is sent only after a fresh history.
    const held = reduce(failedRead, file('entity-1'));
    expect(fileOf(held)).toBe(sheet);
    expect(checking(held).request).toBeNull();
    const fresh = listed(reduce(held, { type: 'retry' }));
    expect(fileOf(fresh)).toBe(sheet);
    expect(checking(fresh).request).toMatchObject({ source: { entity: 'entity-1' } });
    // Without that entity in the fresh history neither it nor its file stays.
    const moved = listed(reduce(held, { type: 'retry' }), only('entity-2'));
    expect(draftOf(moved)).toEqual({ file: null, entity: 'entity-2', predecessor: null });
    expect(noteOf(moved)).toBe('entityGone');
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
