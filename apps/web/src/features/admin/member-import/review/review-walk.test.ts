import {
  explore,
  faultsOf,
  own,
  startOf,
  type Trace,
} from '@/components/membership/member-import-walk.test-support';
import { seal } from '@/components/membership/member-import-sealed';
import { describe, expect, it } from 'vitest';
import type { Reason } from './review-contract';
import { reduce } from './review-reducer';
import { rules, type Event, type State } from './review-state';
import { answered, failed, go, listed, listing, reviewLane } from './review-walk.test-support';

type Step = Event | ((trace: Trace<State>) => Event);
type Name = Parameters<typeof answered>[1];
/** Answers the current read, or the current request. An event nobody waits for changes nothing. */
const list =
  (name: keyof typeof listing, viewer?: string): Step =>
  ({ state }) =>
    listed(state.reading?.id ?? -1, name, viewer);
const answer =
  (name: Name, viewer?: string): Step =>
  ({ state }) =>
    answered(state.request?.id ?? -1, name, viewer);
const fail =
  (code: Parameters<typeof failed>[2]): Step =>
  ({ state }) =>
    failed('answered', state.request?.id ?? -1, code);
const reason: Step = ({ epoch }) => ({ type: 'reason', reason: own(epoch) as Reason });
const samePages: Step = { type: 'page', pages: {} };
const outcome: Step = { type: 'outcome' };
const renew: Step = { type: 'renew' };

const detail = [list('pending'), { type: 'open', listId: 'list-1' }, answer('pending')] as const;
const chosen = [...detail, { type: 'choose', choice: 'rejected' }, reason] as const;
const lost = [...chosen, { type: 'confirm' }, answer('ready'), fail('lost')] as const;

/** Walks the steps and returns the last state and everything the oracles found on the way. */
function reach(...steps: readonly Step[]) {
  const faults: string[] = [];
  let trace = startOf(reviewLane);
  for (const next of steps) {
    trace = go(trace, typeof next === 'function' ? next(trace) : next);
    faults.push(...trace.faults);
  }
  return { state: trace.state, faults };
}
const walk = (...steps: readonly Step[]) => reach(...steps).faults;

// The failures that R-03 reproduced on f323c9c00, as walks through the same oracles.
describe('R-03 on the review screen', () => {
  // Each named walk first shows that it reached the state it is about.
  it('1: shows nothing of the earlier session after a conflict', () => {
    expect(reach(...lost).state.owed).toMatchObject({
      shown: { decision: { choice: 'rejected' } },
    });
    expect(reach(...lost, samePages, list('elsewhere'), outcome).state.request?.kind).toBe(
      'outcome'
    );
    expect(walk(...lost, samePages, list('elsewhere'), outcome, fail('conflict'))).toEqual([]);
    expect(walk(...lost, outcome, fail('conflict'))).toEqual([]);
  });

  it('2: shows no private reason after an unknown outcome of a list on no page', () => {
    const { state } = reach(...lost, samePages, list('elsewhere'), outcome, answer('unknown'));
    expect(state.owed).toMatchObject({ checked: true, shown: null });
    expect(walk(...lost, samePages, list('elsewhere'), outcome, answer('unknown'))).toEqual([]);
  });

  it('3: uses no evidence, reason or permission from before a return', () => {
    expect(reach(...chosen).state.flow).toMatchObject({
      at: 'detail',
      draft: { choice: 'rejected' },
    });
    const { state } = reach(...chosen, samePages, list('pending'), { type: 'confirm' });
    expect(state.request).toMatchObject({ kind: 'load' });
    expect(walk(...chosen, samePages, list('pending'), { type: 'confirm' })).toEqual([]);
  });

  it('4: opens nothing for another session that the earlier one was opening', () => {
    const opening = [list('pending'), { type: 'open', listId: 'list-1' }] as const;
    let trace = startOf(reviewLane);
    // The opening has to be on its way, or nothing was there to open for the other session.
    const pending = opening.reduce(
      (at, next) => go(at, typeof next === 'function' ? next(at) : next),
      trace
    );
    expect(pending.state.request).toMatchObject({ kind: 'load', target: { listId: 'list-1' } });
    for (const next of [...opening, samePages, list('pending', 'B'), list('pending', 'B')]) {
      trace = go(trace, typeof next === 'function' ? next(trace) : next);
    }
    expect(trace.state.request).toBeNull();
    expect(trace.state.flow).toEqual({ at: 'queue', note: 'sessionChanged' });
  });

  it('5: renews a second lost decision only after its own outcome check', () => {
    const again = [
      outcome,
      answer('unknown'),
      renew,
      answer('ready'),
      { type: 'reconfirm' },
    ] as const;
    expect(reach(...lost, ...again).state.request).toMatchObject({ kind: 'write', first: null });
    const { state, faults } = reach(...lost, ...again, fail('lost'), renew);
    expect(faults).toEqual([]);
    expect(state.owed).toMatchObject({ checked: false });
    expect(state.request).toBeNull();
  });
});

describe('the generated walk of the review screen', () => {
  const traces = explore(reviewLane);

  it('reaches every view, and each kind of request', () => {
    const reached = traces.map(({ state }) => reviewLane.signature(state)).join('\n');
    for (const part of [
      'reconfirm',
      'open',
      'done',
      'expired',
      'noDelegation',
      'error',
      'refused',
    ]) {
      expect(reached).toContain(part);
    }
    for (const kind of ['load', 'prepare', 'write', 'outcome', 'renew']) {
      expect(reached).toContain(` ${kind} `);
    }
  });

  // Every answer that is still on its way is delivered from every state, not a sample of them.
  it('shows only what an answer allows and keeps every duty, from every state by every event', () => {
    expect(faultsOf(reviewLane, traces)).toEqual([]);
    // Many thousand steps: a few seconds alone, and more beside other test files.
  }, 120_000);
});

// The walker has to find what it says it finds: the real reducer with one planted fault each.
describe('the walker', () => {
  const planted = (fault: typeof reduce, owes = reviewLane.owes) => {
    const lane = { ...reviewLane, reduce: fault, owes };
    return faultsOf(lane, explore(lane)).join('\n');
  };
  const forgetful: typeof reduce = (state, event) =>
    event.type === 'open' ? reduce({ ...state, owed: null }, event) : reduce(state, event);

  it('finds a page event that the reducer ignores', () => {
    const faults = planted((state, event) =>
      event.type === 'page' && state.flow.at === 'detail' ? state : reduce(state, event)
    );
    expect(faults).toContain('counts epoch');
  }, 120_000);

  it('finds a duty that ends without an outcome', () => {
    expect(planted(forgetful)).toContain('ends the duty to check without an outcome');
  }, 120_000);

  it('finds a first write that replaces one without an outcome', () => {
    // This lane also claims that the duty is kept, so only what is sent can show the fault.
    const faults = planted(forgetful, () => true);
    expect(faults).toContain('starts something else while an outcome is unknown');
    expect(faults).toContain('sends a first write while an outcome is unknown');
  }, 120_000);
});

// The same for the newest rule of the walker.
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
    const lane = { ...reviewLane, reduce: lenient };
    expect(faultsOf(lane, explore(lane)).join('\n')).toContain(
      'sends renew without an outcome check'
    );
  }, 120_000);
});

// The same walk for a screen that replaced one of the same tab, which left a write without an outcome.
describe('the generated walk after the screen was lost', () => {
  const target = { entity: 'entity-1', listId: 'list-1' };
  const held = {
    viewer: 'A',
    about: target,
    sent: seal({
      target,
      decision: { choice: 'approved' as const },
      key: 'key-1',
      intent: 'intent-1',
    }),
  };
  const lane = { ...reviewLane, initial: rules.begin({ changed: false, held }), heldFor: 'A' };
  const traces = explore(lane);

  it('reaches the recovery, its end and every state of the read', () => {
    const reached = traces.map(({ state }) => lane.signature(state)).join('\n');
    for (const part of ['reconfirm', 'open', 'done', 'error', 'refused', 'queue']) {
      expect(reached).toContain(part);
    }
  });

  it('keeps the duty and every rule from every state by every event', () => {
    expect(faultsOf(lane, traces)).toEqual([]);
  }, 120_000);
});
