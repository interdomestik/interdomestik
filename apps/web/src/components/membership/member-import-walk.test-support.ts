// The shared walker of the two import screens. It drives a reducer with every event it accepts and
// checks what the state shows after each one. Its own count of the epoch comes from the events, not
// from the reducer, so a reducer that forgets a collapse is found here.

const DEFINITE = new Set(['refused', 'conflict', 'stale']);
/** A mark in a server answer: the number of the request that this answer belongs to. */
export const mark = (id: number) => `~${id}~`;
/** A mark in the person's own unsent input: the epoch in which it was made. */
export const own = (epoch: number) => `~u${epoch}~`;

type Answer = Readonly<{ status: string; code?: string; viewer?: string | null }>;
type Answered = Readonly<{ type: string; id?: number; answer?: Answer }>;
export type Sent = Readonly<{
  id: number;
  kind: 'read' | 'write' | 'outcome' | 'renew' | 'other';
  /** A write after an earlier one that nobody has confirmed. */
  again?: boolean;
}>;

export type Lane<State, Event extends Readonly<{ type: string }>> = Readonly<{
  initial: State;
  reduce: (state: State, event: Event) => State;
  reading: (state: State) => number | null;
  request: (state: State) => Sent | null;
  /** All content outside the sealed record. */
  shown: (state: State) => unknown;
  keeps: (state: State) => boolean;
  /** The reducer's own count, which must be the count of the events. */
  epochOf?: (state: State) => number;
  /** One canonical state per signature is explored. */
  signature: (state: State) => string;
  events: (state: State, epoch: number, late: number) => readonly Event[];
}>;

export type Trace<State> = Readonly<{
  state: State;
  epoch: number;
  viewer: string | null;
  sentIn: ReadonlyMap<number, number>;
  /** An outcome check was answered in this epoch, after the last write. */
  checked: boolean;
  path: readonly string[];
  faults: readonly string[];
}>;

export const startOf = <State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>
): Trace<State> => ({
  state: lane.initial,
  epoch: 0,
  viewer: null,
  sentIn: new Map([[lane.reading(lane.initial) ?? 0, 0]]),
  checked: false,
  path: [],
  faults: [],
});

const text = (value: unknown) =>
  JSON.stringify(value, (_key, part: unknown) => {
    if (part instanceof Map) return [...part];
    return part instanceof File ? part.name : part;
  });

function describe(event: Answered): string {
  const { type, answer, id } = event;
  if (!answer) return text(event);
  const told = [answer.status, answer.code, answer.viewer].filter(Boolean).join(' ');
  return `${type}#${id} ${told}`;
}

/** The marks in a text that do not belong to the present epoch. */
export function strangers(shown: string, trace: Pick<Trace<unknown>, 'epoch' | 'sentIn'>) {
  const answers = [...shown.matchAll(/~(\d+)~/g)].map(([, id]) => Number(id));
  const inputs = [...shown.matchAll(/~u(\d+)~/g)].map(([, epoch]) => Number(epoch));
  return [
    ...answers.filter(id => trace.sentIn.get(id) !== trace.epoch).map(id => `answer ${id}`),
    ...inputs.filter(epoch => epoch !== trace.epoch).map(epoch => `input of epoch ${epoch}`),
  ];
}

export function step<State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>,
  trace: Trace<State>,
  event: Event
): Trace<State> {
  const { type, id, answer }: Answered = event;
  const before = trace.state;
  const asked = lane.request(before);
  const state = lane.reduce(before, event);
  const read = type === 'listed' && id === lane.reading(before);
  const current = read || (type === 'answered' && id === asked?.id);
  const tag = current && answer?.status !== 'failed' ? (answer?.viewer ?? null) : null;
  const stranger = tag !== null && trace.viewer !== null && tag !== trace.viewer;
  const refused = current && answer?.status === 'failed' && DEFINITE.has(answer.code ?? '');
  const turned = (type === 'resume' || type === 'page') && state !== before;
  const ended = stranger || refused || turned;

  const epoch = trace.epoch + (ended ? 1 : 0);
  const sentIn = new Map(trace.sentIn);
  const reading = lane.reading(state);
  if (reading !== null && !sentIn.has(reading)) sentIn.set(reading, epoch);
  const request = lane.request(state);
  const fresh = request !== null && !sentIn.has(request.id);
  if (fresh) sentIn.set(request.id, epoch);

  const answeredCheck = current && asked?.kind === 'outcome' && answer?.status === 'unknown';
  const checked = !ended && (trace.checked || answeredCheck);
  const faults = strangers(text(lane.shown(state)), { epoch, sentIn }).map(
    found => `shows ${found} in epoch ${epoch}`
  );
  if (fresh && !checked && (request.kind === 'renew' || request.again)) {
    faults.push(`sends ${request.kind} without an outcome check`);
  }
  if (lane.epochOf && lane.epochOf(state) !== epoch) {
    faults.push(`counts epoch ${lane.epochOf(state)} and not ${epoch}`);
  }
  if (stranger && lane.keeps(state)) faults.push('keeps a record of another session');

  // Also after a refused read: the next session may be another one, and must be noticed as such.
  let viewer = trace.viewer;
  if (stranger) viewer = null;
  else if (read && tag !== null) viewer = tag;
  return {
    state,
    epoch,
    viewer,
    sentIn,
    checked: fresh && request.kind === 'write' ? false : checked,
    path: [...trace.path, describe(event)],
    faults,
  };
}

const LATE = 999;
const lateOf = <State>(trace: Trace<State>, current: readonly (number | null)[]) =>
  [...trace.sentIn.keys()].reverse().find(id => !current.includes(id)) ?? LATE;
export const eventsOf = <State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>,
  trace: Trace<State>
) => {
  const current = [lane.reading(trace.state), lane.request(trace.state)?.id ?? null];
  return lane.events(trace.state, trace.epoch, lateOf(trace, current));
};

/** Small deterministic generator, so a found walk can be repeated. */
export function seeded(seed: number) {
  let value = seed;
  return (below: number) => {
    value = (Math.imul(value, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (value >>> 8) % below;
  };
}

/** One canonical trace for every signature that any sequence of events reaches. */
export function explore<State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>
): readonly Trace<State>[] {
  const found = new Map<string, Trace<State>>();
  const signature = (trace: Trace<State>) => `${lane.signature(trace.state)} ${trace.checked}`;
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
