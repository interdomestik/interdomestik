import {
  explore,
  faultsOf,
  startOf,
  type Trace,
} from '@/components/membership/member-import-walk.test-support';
import { describe, expect, it } from 'vitest';
import type { Event, State } from './staff-import-state';
import {
  answered,
  failed,
  go,
  listed,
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
const resume: Step = { type: 'resume' };
const outcome: Step = { type: 'outcome' };
const renew: Step = { type: 'renew' };
const submit: Step = { type: 'submit', verified: true };

const check = [
  { type: 'chooseFile', file: sheet, viewer: 'A', corrects: null },
  { type: 'check' },
  answer('eligible'),
] as const;
const lost = [list('returned'), ...check, submit, fail('lost')] as const;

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
    const { state, faults } = walk(
      ...lost,
      resume,
      list('recorded'),
      answer('unknown'),
      ...conflict
    );
    expect(faults).toEqual([]);
    expect(JSON.stringify(staffLane.shown(state))).not.toContain('Company');
  });

  it('5: renews a second lost submission only after its own outcome check', () => {
    const again = [outcome, answer('unknown'), renew, answer('eligible'), submit] as const;
    expect(walk(...lost, ...again, fail('lost'), renew).faults).toEqual([]);
  });

  it('H1: sends no correction that another page no longer shows', () => {
    const correct = [list('returned'), { type: 'correct', listId: 'returned' }, ...check] as const;
    const { state, faults } = walk(
      ...correct,
      { type: 'page', page: 2 },
      list('elsewhere'),
      submit
    );
    expect(faults).toEqual([]);
    expect(state.request).toBeNull();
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
  }, 30_000);
});
