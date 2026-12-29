// The shared walker of the two import screens. It drives a reducer with every event it accepts and
// checks what the state shows after each one. What it knows comes from the events alone: its own
// count of the epoch, what the last answers allow, and whether a write still waits for its outcome.
// So a reducer that forgets a collapse, keeps what an answer took away or drops a duty is found here.

import { seeded } from './member-import-seeded.test-support';
import { step } from './member-import-walk-step.test-support';

export { seeded } from './member-import-seeded.test-support';
export { step, strangers } from './member-import-walk-step.test-support';
/** A mark in a server answer: the number of the request that this answer belongs to. */
export const mark = (id: number) => `~${id}~`;
/** A mark in the person's own unsent input: the epoch in which it was made. */
export const own = (epoch: number) => `~u${epoch}~`;

type Answer = Readonly<{ status: string; code?: string; viewer?: string | null }>;
export type Answered = Readonly<{
  type: string;
  id?: number;
  answer?: Answer;
  confirmed?: boolean;
  /** The name of a fake answer, for the path of a found fault. No reducer reads it. */
  says?: string;
}>;
export type Sent = Readonly<{
  id: number;
  kind: 'write' | 'outcome' | 'renew' | 'other';
  /** A write after an earlier one that nobody has confirmed. */
  again?: boolean;
  /** Which answers it can get: the name of the request for `answers`. */
  ask: string;
}>;
const READ = 'read';

export type Lane<State, Event extends Readonly<{ type: string }>> = Readonly<{
  initial: State;
  /** Whose write `initial` owes, when an earlier screen of the tab sent it. */
  heldFor?: string;
  reduce: (state: State, event: Event) => State;
  reading: (state: State) => number | null;
  request: (state: State) => Sent | null;
  /** All content outside the sealed record. */
  shown: (state: State) => unknown;
  keeps: (state: State) => boolean;
  /** The reducer still holds the write that nobody has confirmed. */
  owes: (state: State) => boolean;
  /** What the screen holds that an answer must allow, as `pending:list-1` or `entity:entity-1`. */
  claims: (state: State) => readonly string[];
  /** What the state does that nothing can allow, as a sentence. A file under another entity, say. */
  misuse?: (state: State) => readonly string[];
  /** What a successful answer allows. `before` is the state that it answers. */
  grants: (before: State, event: Event) => readonly string[];
  /** The answers that say what became of a write. */
  results: ReadonlySet<string>;
  /** A list answer that shows the terminal state of what the write was about. */
  settled?: (event: Event) => boolean;
  /** The reducer's own count, which must be the count of the events. */
  epochOf?: (state: State) => number;
  /** One canonical state per signature is explored. */
  signature: (state: State) => string;
  /** Everything the person can do. */
  events: (state: State, epoch: number) => readonly Event[];
  /** Every answer that the read or the request with this number can get. */
  answers: (id: number, ask: string) => readonly Event[];
}>;

export type Trace<State> = Readonly<{
  state: State;
  epoch: number;
  viewer: string | null;
  sentIn: ReadonlyMap<number, number>;
  /** Every read and request that was sent and not answered: each may still answer, however late. */
  waiting: ReadonlyMap<number, string>;
  /** An outcome check was answered in this epoch, after the last write. */
  checked: boolean;
  /** The last write, while nobody has said what became of it. */
  owed: number | null;
  /** What the last list answer allows, and the answers to what was asked after it. */
  granted: ReadonlySet<string>;
  /** The number of list answers so far, and for every request the number when it was sent. */
  lists: number;
  askedAt: ReadonlyMap<number, number>;
  path: readonly string[];
  faults: readonly string[];
}>;

export const startOf = <State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>
): Trace<State> => {
  const first = lane.reading(lane.initial) ?? 0;
  return {
    state: lane.initial,
    epoch: 0,
    viewer: lane.heldFor ?? null,
    sentIn: new Map([[first, 0]]),
    waiting: new Map([[first, READ]]),
    checked: false,
    // No request of this screen has the number 0.
    owed: lane.heldFor === undefined ? null : 0,
    granted: new Set(),
    lists: 0,
    askedAt: new Map(),
    path: [],
    faults: [],
  };
};

/** What the person can do, and every answer that is still on its way: none is too late to come. */
export const eventsOf = <State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>,
  trace: Trace<State>
): readonly Event[] => [
  ...lane.events(trace.state, trace.epoch),
  ...[...trace.waiting].flatMap(([id, ask]) => lane.answers(id, ask)),
];

/** One canonical trace for every signature that any sequence of events reaches. */
export function explore<State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>
): readonly Trace<State>[] {
  const found = new Map<string, Trace<State>>();
  // With the answer of the owed write still on its way, and without it.
  const signature = (trace: Trace<State>) =>
    [
      lane.signature(trace.state),
      trace.checked,
      trace.owed !== null,
      trace.owed !== null && trace.waiting.has(trace.owed),
      // A request that a list answer has overtaken is another situation than a fresh one.
      trace.askedAt.get(lane.request(trace.state)?.id ?? -1) === trace.lists,
    ].join(' ');
  const open = [startOf(lane)];
  found.set(signature(open[0]), open[0]);
  for (const trace of open) {
    for (const event of eventsOf(lane, trace)) {
      const next = step(lane, trace, event);
      const key = signature(next);
      if (found.has(key)) continue;
      found.set(key, next);
      open.push(next);
    }
  }
  return open;
}

/** Every event from every canonical state, each followed by random walks of three more steps. */
export function faultsOf<State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>,
  traces: readonly Trace<State>[],
  walks = 3
): readonly string[] {
  const faults = new Map<string, string>();
  const note = (trace: Trace<State>) => {
    for (const fault of trace.faults) {
      const kind = fault.replace(/\d+/g, 'n');
      const told = `${fault}: ${trace.path.join(' > ')}`;
      const known = faults.get(kind);
      if (!known || told.length < known.length) faults.set(kind, told);
    }
  };
  const random = seeded(20_261_222);
  for (const trace of traces) {
    for (const event of eventsOf(lane, trace)) {
      const first = step(lane, trace, event);
      note(first);
      // An event that changed nothing leads where the walks from this state already go.
      if (first.state === trace.state) continue;
      for (let walk = 0; walk < walks; walk += 1) {
        let next = first;
        for (let more = 0; more < 3; more += 1) {
          const events = eventsOf(lane, next);
          next = step(lane, next, events[random(events.length)]);
          note(next);
        }
      }
    }
  }
  return [...faults.values()];
}
