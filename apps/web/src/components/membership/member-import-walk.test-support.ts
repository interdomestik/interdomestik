// The shared walker of the two import screens. It drives a reducer with every event it accepts and
// checks what the state shows after each one. What it knows comes from the events alone: its own
// count of the epoch, what the last answers allow, and whether a write still waits for its outcome.
// So a reducer that forgets a collapse, keeps what an answer took away or drops a duty is found here.

const DEFINITE = new Set(['refused', 'conflict', 'stale']);
/** A mark in a server answer: the number of the request that this answer belongs to. */
export const mark = (id: number) => `~${id}~`;
/** A mark in the person's own unsent input: the epoch in which it was made. */
export const own = (epoch: number) => `~u${epoch}~`;

type Answer = Readonly<{ status: string; code?: string; viewer?: string | null }>;
type Answered = Readonly<{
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
    viewer: null,
    sentIn: new Map([[first, 0]]),
    waiting: new Map([[first, READ]]),
    checked: false,
    owed: null,
    granted: new Set(),
    lists: 0,
    askedAt: new Map(),
    path: [],
    faults: [],
  };
};

const text = (value: unknown) =>
  JSON.stringify(value, (_key, part: unknown) => {
    if (part instanceof Map) return [...part];
    return part instanceof File ? part.name : part;
  });

function describe(event: Answered): string {
  const { type, answer, id, says } = event;
  if (!answer) return text(event);
  const told = [says ?? answer.status, answer.code, answer.viewer].filter(Boolean).join(' ');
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
  const { type, id, answer, confirmed }: Answered = event;
  const before = trace.state;
  const asked = lane.request(before);
  const state = lane.reduce(before, event);
  const read = type === 'listed' && id === lane.reading(before);
  const current = read || (type === 'answered' && id === asked?.id);
  const failure = answer?.status === 'failed' ? (answer.code ?? '') : null;
  const tag = current && failure === null ? (answer?.viewer ?? null) : null;
  const stranger = tag !== null && trace.viewer !== null && tag !== trace.viewer;
  const refused = current && failure !== null && DEFINITE.has(failure);
  // A return or a page change ends the epoch, whatever the reducer makes of it.
  const turned = type === 'resume' || type === 'page';
  const ended = stranger || refused || turned;
  const success = current && failure === null && !stranger;

  const epoch = trace.epoch + (ended ? 1 : 0);
  const sentIn = new Map(trace.sentIn);
  const waiting = new Map(trace.waiting);
  if (id !== undefined) waiting.delete(id);
  const reading = lane.reading(state);
  if (reading !== null && !sentIn.has(reading)) {
    sentIn.set(reading, epoch);
    waiting.set(reading, READ);
  }
  const request = lane.request(state);
  const fresh = request !== null && !sentIn.has(request.id);
  const lists = trace.lists + (read && success ? 1 : 0);
  const askedAt = new Map(trace.askedAt);
  if (fresh) {
    sentIn.set(request.id, epoch);
    waiting.set(request.id, request.ask);
    askedAt.set(request.id, lists);
  }

  const faults = strangers(text(lane.shown(state)), { epoch, sentIn }).map(
    found => `shows ${found} in epoch ${epoch}`
  );
  if (lane.epochOf && lane.epochOf(state) !== epoch) {
    faults.push(`counts epoch ${lane.epochOf(state)} and not ${epoch}`);
  }
  if (stranger && lane.keeps(state)) faults.push('keeps a record of another session');

  // (a) What stays after a fresh answer is what that answer allows again. An answer to what was
  // asked before the last list answer is older than that list: it allows nothing new.
  let granted = ended ? new Set<string>() : trace.granted;
  const overtaken = !read && trace.askedAt.get(id ?? -1) !== trace.lists;
  if (success && !overtaken) {
    const allowed = lane.grants(before, event);
    granted = new Set(read ? allowed : [...granted, ...allowed]);
  }
  for (const claim of lane.claims(state)) {
    if (!granted.has(claim)) faults.push(`keeps ${claim}, which the last answer does not allow`);
  }

  // (b) A write without a known outcome is owed a check until an outcome, a Leave or another session.
  const told =
    current && type === 'answered' && asked !== null && asked.kind !== 'other' && !stranger;
  const result = told && failure === null && lane.results.has(answer?.status ?? '');
  const unsent = told && asked.kind === 'write' && !asked.again && (failure ?? 'lost') !== 'lost';
  const shownDone = read && success && (lane.settled?.(event) ?? false);
  const left = type === 'leave' && confirmed === true && state !== before;
  let owed = stranger || result || unsent || shownDone || left ? null : trace.owed;
  if (owed !== null && !lane.owes(state)) faults.push('ends the duty to check without an outcome');

  const answeredCheck = current && asked?.kind === 'outcome' && answer?.status === 'unknown';
  const checked = !ended && (trace.checked || answeredCheck);
  if (fresh) {
    const repeats = request.kind === 'renew' || (request.kind === 'write' && request.again);
    if (repeats && !checked) faults.push(`sends ${request.kind} without an outcome check`);
    if (owed !== null && request.kind === 'write' && !request.again) {
      faults.push('sends a first write while an outcome is unknown');
    }
    if (owed !== null && request.kind === 'other') {
      faults.push('starts something else while an outcome is unknown');
    }
    if (request.kind === 'write') owed = request.id;
  }

  // Also after a refused read: the next session may be another one, and must be noticed as such.
  let viewer = trace.viewer;
  if (stranger) viewer = null;
  else if (read && tag !== null) viewer = tag;
  return {
    state,
    epoch,
    viewer,
    sentIn,
    waiting,
    checked: fresh && request.kind === 'write' ? false : checked,
    owed,
    granted,
    lists,
    askedAt,
    path: [...trace.path, describe(event)],
    faults,
  };
}

/** What the person can do, and every answer that is still on its way: none is too late to come. */
export const eventsOf = <State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>,
  trace: Trace<State>
): readonly Event[] => [
  ...lane.events(trace.state, trace.epoch),
  ...[...trace.waiting].flatMap(([id, ask]) => lane.answers(id, ask)),
];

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
