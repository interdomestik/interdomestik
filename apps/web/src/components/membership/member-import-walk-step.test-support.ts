// One step of the shared walker: what an event means by itself, and what the state may not show or
// send after it. Nothing here asks the reducer whether it was right.

import { describe, text } from './member-import-walk-text.test-support';
import type { Answered, Lane, Sent, Trace } from './member-import-walk.test-support';

const DEFINITE = new Set(['refused', 'conflict', 'stale']);

/** The marks in a text that do not belong to the present epoch. */
export function strangers(shown: string, trace: Pick<Trace<unknown>, 'epoch' | 'sentIn'>) {
  const answers = [...shown.matchAll(/~(\d+)~/g)].map(([, id]) => Number(id));
  const inputs = [...shown.matchAll(/~u(\d+)~/g)].map(([, epoch]) => Number(epoch));
  return [
    ...answers.filter(id => trace.sentIn.get(id) !== trace.epoch).map(id => `answer ${id}`),
    ...inputs.filter(epoch => epoch !== trace.epoch).map(epoch => `input of epoch ${epoch}`),
  ];
}

type Typed = Readonly<{ type: string }>;

/** What the event says, known without the state that the reducer made of it. */
function meaningOf<State, Event extends Typed>(
  lane: Lane<State, Event>,
  trace: Trace<State>,
  event: Event
) {
  const { type, id, answer }: Answered = event;
  const asked = lane.request(trace.state);
  const read = type === 'listed' && id === lane.reading(trace.state);
  const current = read || (type === 'answered' && id === asked?.id);
  const failure = answer?.status === 'failed' ? (answer.code ?? '') : null;
  const tag = current && failure === null ? (answer?.viewer ?? null) : null;
  const stranger = tag !== null && trace.viewer !== null && tag !== trace.viewer;
  const refused = current && failure !== null && DEFINITE.has(failure);
  // A return or a page change ends the epoch, whatever the reducer makes of it.
  const turned = type === 'resume' || type === 'page';
  const ended = stranger || refused || turned;
  const success = current && failure === null && !stranger;
  // An answer to what was asked before the last list answer is older than that list.
  const overtaken = !read && trace.askedAt.get(id ?? -1) !== trace.lists;
  const epoch = trace.epoch + (ended ? 1 : 0);
  return { asked, read, current, failure, tag, stranger, ended, success, overtaken, epoch };
}
type Meaning = ReturnType<typeof meaningOf>;

/** The reads and requests on their way after the event. */
function sentAfter<State, Event extends Typed>(
  lane: Lane<State, Event>,
  trace: Trace<State>,
  { id }: Answered,
  state: State,
  { epoch, read, success }: Meaning
) {
  const sentIn = new Map(trace.sentIn);
  const waiting = new Map(trace.waiting);
  if (id !== undefined) waiting.delete(id);
  const reading = lane.reading(state);
  if (reading !== null && !sentIn.has(reading)) {
    sentIn.set(reading, epoch);
    waiting.set(reading, 'read');
  }
  const request = lane.request(state);
  const fresh = request !== null && !sentIn.has(request.id) ? request : null;
  const lists = trace.lists + (read && success ? 1 : 0);
  const askedAt = new Map(trace.askedAt);
  if (fresh) {
    sentIn.set(fresh.id, epoch);
    waiting.set(fresh.id, fresh.ask);
    askedAt.set(fresh.id, lists);
  }
  return { sentIn, waiting, lists, askedAt, fresh };
}

/** Marks of another epoch, a wrong count of it, and what another session left. */
function shownFaults<State, Event extends Typed>(
  lane: Lane<State, Event>,
  state: State,
  sentIn: ReadonlyMap<number, number>,
  { epoch, stranger }: Meaning
) {
  const faults = strangers(text(lane.shown(state)), { epoch, sentIn }).map(
    found => `shows ${found} in epoch ${epoch}`
  );
  if (lane.epochOf && lane.epochOf(state) !== epoch) {
    faults.push(`counts epoch ${lane.epochOf(state)} and not ${epoch}`);
  }
  if (stranger && lane.keeps(state)) faults.push('keeps a record of another session');
  return faults;
}

/**
 * (a) What stays after a fresh answer is what that answer allows again. An answer to what was asked
 * before the last list answer is older than that list: it allows nothing new.
 */
function grantedAfter<State, Event extends Typed>(
  lane: Lane<State, Event>,
  trace: Trace<State>,
  event: Event,
  { ended, success, overtaken, read }: Meaning
) {
  const granted = ended ? new Set<string>() : trace.granted;
  if (!success || overtaken) return granted;
  const allowed = lane.grants(trace.state, event);
  return new Set(read ? allowed : [...granted, ...allowed]);
}

/** (b) A write without a known outcome is owed a check until an outcome, a Leave or another session. */
function endsDuty<State, Event extends Typed>(
  lane: Lane<State, Event>,
  trace: Trace<State>,
  event: Event,
  state: State,
  { asked, read, current, failure, stranger, success }: Meaning
) {
  const { type, answer, confirmed }: Answered = event;
  const told =
    current && type === 'answered' && asked !== null && asked.kind !== 'other' && !stranger;
  const result = told && failure === null && lane.results.has(answer?.status ?? '');
  const unsent = told && asked.kind === 'write' && !asked.again && (failure ?? 'lost') !== 'lost';
  const shownDone = read && success && (lane.settled?.(event) ?? false);
  const left = type === 'leave' && confirmed === true && state !== trace.state;
  return stranger || result || unsent || shownDone || left;
}

/** What may not be sent now. */
function sendFaults({ kind, again }: Sent, checked: boolean, owed: boolean) {
  const faults: string[] = [];
  const repeats = kind === 'renew' || (kind === 'write' && again);
  if (repeats && !checked) faults.push(`sends ${kind} without an outcome check`);
  if (owed && kind === 'write' && !again) {
    faults.push('sends a first write while an outcome is unknown');
  }
  if (owed && kind === 'other') faults.push('starts something else while an outcome is unknown');
  return faults;
}

/** Also after a refused read: the next session may be another one, and must be noticed as such. */
function viewerAfter(viewer: string | null, { stranger, read, tag }: Meaning) {
  if (stranger) return null;
  return read && tag !== null ? tag : viewer;
}

export function step<State, Event extends Typed>(
  lane: Lane<State, Event>,
  trace: Trace<State>,
  event: Event
): Trace<State> {
  const { answer }: Answered = event;
  const meaning = meaningOf(lane, trace, event);
  const { asked, current, ended, overtaken, epoch } = meaning;
  const state = lane.reduce(trace.state, event);
  const { fresh, ...sent } = sentAfter(lane, trace, event, state, meaning);
  const faults = shownFaults(lane, state, sent.sentIn, meaning);

  const granted = grantedAfter(lane, trace, event, meaning);
  for (const claim of lane.claims(state)) {
    if (!granted.has(claim)) faults.push(`keeps ${claim}, which the last answer does not allow`);
  }
  faults.push(...(lane.misuse?.(state) ?? []));

  const owed = endsDuty(lane, trace, event, state, meaning) ? null : trace.owed;
  if (owed !== null && !lane.owes(state)) faults.push('ends the duty to check without an outcome');
  // An outcome check that a list answer has overtaken is older than that list: it is no check.
  const answeredCheck =
    current && asked?.kind === 'outcome' && answer?.status === 'unknown' && !overtaken;
  const checked = !ended && (trace.checked || answeredCheck);
  if (fresh) faults.push(...sendFaults(fresh, checked, owed !== null));
  const writes = fresh?.kind === 'write';
  return {
    state,
    epoch,
    viewer: viewerAfter(trace.viewer, meaning),
    ...sent,
    checked: writes ? false : checked,
    owed: writes ? fresh.id : owed,
    granted,
    path: [...trace.path, describe(event)],
    faults,
  };
}
