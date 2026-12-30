import {
  explore,
  faultsOf,
  startOf,
  type Trace,
} from '@/components/membership/member-import-walk.test-support';
import { seal } from '@/components/membership/member-import-sealed';
import { describe, expect, it } from 'vitest';
import { reduce } from './staff-import-reducer';
import { rules, type Event, type State } from './staff-import-state';
import {
  answered,
  failed,
  go,
  listed,
  correction,
  listing,
  sheet,
  staffLane,
} from './staff-import-walk.test-support';

type Step = Event | ((trace: Trace<State>) => Event);
/** Answers the current read, or the current request. An event nobody waits for changes nothing. */
const list =
  (name: keyof typeof listing, viewer?: string): Step =>
  ({ state }) =>
    listed(state.reading?.id ?? -1, name, viewer);
const unread =
  (code: Parameters<typeof failed>[2]): Step =>
  ({ state }) =>
    failed('listed', state.reading?.id ?? -1, code);
const answer =
  (name: Parameters<typeof answered>[1], viewer?: string): Step =>
  ({ state }) =>
    answered(state.request?.id ?? -1, name, viewer);
const fail =
  (code: Parameters<typeof failed>[2]): Step =>
  ({ state }) =>
    failed('answered', state.request?.id ?? -1, code);
const firstPage: Step = { type: 'page', page: 1 };
const outcome: Step = { type: 'outcome' };
const renew: Step = { type: 'renew' };
const submit: Step = { type: 'submit', verified: true };

const check = [
  { type: 'chooseFile', file: sheet, viewer: 'A', entity: 'entity-1', corrects: null },
  { type: 'check', of: sheet, copy: sheet },
  answer('eligible'),
] as const;
const lost = [list('returned'), ...check, submit, fail('lost')] as const;
/** The same check for the returned list: the file comes from the field of that correction. */
const correct = [
  list('returned'),
  { type: 'correct', listId: 'returned' },
  { type: 'chooseFile', file: correction, viewer: 'A', entity: 'entity-1', corrects: 'returned' },
  { type: 'check', of: correction, copy: correction },
  answer('eligible'),
] as const;

/** Walks the steps and returns the last state and everything the oracles found on the way. */
function walk(...steps: readonly Step[]) {
  const faults: string[] = [];
  let trace = startOf(staffLane);
  for (const next of steps) {
    trace = go(trace, typeof next === 'function' ? next(trace) : next);
    faults.push(...trace.faults);
  }
  return { state: trace.state, faults };
}

// The failures that R-03 reproduced on f323c9c00, as walks through the same oracles.
describe('R-03 on the staff screen', () => {
  it('1: shows nothing of the earlier session after a conflict', () => {
    const conflict = [outcome, fail('conflict'), unread('unavailable')] as const;
    // At f323c9c00 the return checks the outcome by itself, so its answer comes first here.
    // Each named walk first shows that it reached the state it is about.
    expect(walk(...lost).state.owed).not.toBeNull();
    const { state, faults } = walk(
      ...lost,
      firstPage,
      list('recorded'),
      answer('unknown'),
      ...conflict
    );
    expect(faults).toEqual([]);
    expect(JSON.stringify(staffLane.shown(state))).not.toContain('Company');
  });

  it('5: renews a second lost submission only after its own outcome check', () => {
    const again = [outcome, answer('unknown'), renew, answer('eligible'), submit] as const;
    const second = walk(...lost, ...again).state;
    expect(second.request).toMatchObject({ kind: 'write', first: null });
    const { state, faults } = walk(...lost, ...again, fail('lost'), renew);
    expect(faults).toEqual([]);
    expect(state.owed).toMatchObject({ checked: false });
    expect(state.request).toBeNull();
  });

  it('H1: sends no correction that another page no longer shows', () => {
    // The walk has to stand on a checked correction, or it proves nothing about one.
    const checked = walk(...correct).state.flow;
    // The file itself: a subset match also takes null or another file for it.
    expect(checked.at === 'checked' && checked.source.file).toBe(correction);
    expect(checked.at === 'checked' && checked.source.predecessor?.listId).toBe('returned');
    const { state, faults } = walk(
      ...correct,
      { type: 'page', page: 2 },
      list('elsewhere'),
      submit
    );
    expect(faults).toEqual([]);
    expect(state.request).toBeNull();
    expect(state.owed).toBeNull();
    expect(state.flow).toEqual({
      at: 'choose',
      draft: { file: null, entity: 'entity-1', predecessor: null },
      note: 'correctionUnconfirmed',
    });
  });
});

describe('the generated walk of the staff screen', () => {
  const traces = explore(staffLane);

  it('reaches every view, and each kind of request', () => {
    const reached = traces.map(({ state }) => staffLane.signature(state)).join('\n');
    for (const part of [
      'choose',
      'blocked',
      'confirm',
      'reconfirm',
      'open',
      'done',
      'noAssignment',
      'error',
      'refused',
    ]) {
      expect(reached).toContain(part);
    }
    for (const kind of ['check', 'write', 'outcome', 'renew']) {
      expect(reached).toContain(` ${kind} `);
    }
  });

  // Every answer that is still on its way is delivered from every state, not a sample of them.
  it('shows only what an answer allows and keeps every duty, from every state by every event', () => {
    expect(faultsOf(staffLane, traces)).toEqual([]);
    // Many thousand steps: a few seconds alone, and more beside other test files.
  }, 120_000);
});

// The walker has to find what it says it finds: the real reducer with one planted fault.
describe('the walker and an overtaken outcome check', () => {
  it('finds a renewal after an outcome check that a list answer had overtaken', () => {
    const lenient: typeof reduce = (state, event) => {
      const { request } = state;
      const late = event.type === 'answered' && request?.kind === 'outcome';
      // The planted fault: the check counts although a newer list answer came after it was sent.
      return late
        ? reduce({ ...state, request: { ...request, after: state.listNo } }, event)
        : reduce(state, event);
    };
    const lane = { ...staffLane, reduce: lenient };
    expect(faultsOf(lane, explore(lane)).join('\n')).toContain(
      'sends renew without an outcome check'
    );
  }, 120_000);
});

// The same walk for a screen that replaced one of the same tab, which left a write without an outcome.
describe('the generated walk after the screen was lost', () => {
  const held = {
    viewer: 'A',
    about: null,
    sent: seal({
      file: sheet,
      entity: 'entity-1',
      predecessor: null,
      key: 'key-1',
      intent: 'intent-1',
    }),
  };
  const lane = { ...staffLane, initial: rules.begin({ changed: false, held }), heldFor: 'A' };
  const traces = explore(lane);

  it('reaches the recovery, its end and every state of the read', () => {
    const reached = traces.map(({ state }) => lane.signature(state)).join('\n');
    for (const part of ['reconfirm', 'open', 'done', 'error', 'refused', 'choose']) {
      expect(reached).toContain(part);
    }
  });

  it('keeps the duty and every rule from every state by every event', () => {
    expect(faultsOf(lane, traces)).toEqual([]);
  }, 120_000);
});
