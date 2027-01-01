import { runSequentially } from '../../../../database/test/in-order';
import { placeName, type Mark, type Place } from '../matrix-boundaries.test-support';
import { recordCell, recordMatrix, wantsFixtureSample } from './wp18-timing.test-support';

// One matrix for both portals, in memory and on PostgreSQL: a change commits before every statement
// of every operation. Statements are counted while an operation runs, so a new one adds its cells.
export type MatrixStep = 'replace' | 'revoke' | 'own' | 'peer' | 'expire';
type Answer = Readonly<{ ok: boolean; code?: string; value?: unknown }>;
/**
 * What is committed: receipts of the target, by the actor and by anybody, whether one content has
 * two, and the state of its list, which is `pending` until a decision.
 */
type Committed = Readonly<{ own: number; all: number; twice: boolean; state: string }>;
export interface MatrixCell {
  ask(phase?: 'request' | 'replay'): Promise<Answer>;
  /** Commits a change on another connection. */
  change(step: MatrixStep): Promise<void>;
  /** Commits each change before the statement of the next `ask` that its mark names. */
  schedule(marks: readonly Mark[]): void;
  fired(): number;
  /** Changes since `schedule` that were due and did not commit there: they waited or were refused. */
  late(): number;
  receipts(): Promise<Committed>;
  /** What the store itself refuses, such as a statement it does not know. */
  faults(): readonly string[];
}
export type Scenario = Readonly<{
  /** Committed before the request. */
  from: readonly MatrixStep[];
  /** Committed during the request, one or two changes. */
  during: readonly [MatrixStep, MatrixStep?];
  /** Two changes at every pair of statements, or only at the listed ones, instead of together. */
  pairs?: boolean | readonly (readonly [Place, Place])[];
}>;
export type Operation = Readonly<{
  /** An attempt under a key: its refusal would deny a record. */
  keyed: boolean;
  /** Only these operations may write. */
  writes: boolean;
}>;

const UNKNOWN = '{"ok":false,"code":"unknown"}';
const WRITES = new Set<MatrixStep>(['own', 'peer']);
const HIDDEN = new Set([
  'key',
  'intent',
  'proof',
  'view',
  'viewer',
  'expiresAt',
  'listId',
  'submittedAt',
  'verifiedAt',
  'decidedAt',
  'entity',
  'id',
]);
/** The answer without tokens and identifiers, which differ between two runs. */
const plain = (answer: Answer) =>
  JSON.stringify(answer, (name, value: unknown) => (HIDDEN.has(name) ? undefined : value));
const refusal = (answer: string) => answer.startsWith('{"ok":false') && answer !== UNKNOWN;
/** Only a receipt the actor can see may tell an own record from a peer's. */
export const showsOwn = (answer: string) =>
  /"status":"(recorded|existing_upload)"|"own":\{|"recorded":"submitted"/u.test(answer);

/**
 * What an answer says about the target must have been true at some time during the request. This
 * holds after a revocation too, when the answer itself may match no committed state.
 */
function untrue(answer: string, before: Committed, after: Committed) {
  const found: string[] = [];
  const states = [...answer.matchAll(/"current":"(\w+)"/gu)].map(([, state]) => state);
  if (states.some(state => state !== before.state && state !== after.state))
    found.push('a state the target never had');
  if (/"history":\[\{|"status":"decided"/u.test(answer) && after.state === 'pending')
    found.push('a pending target reads as decided');
  if (/"pending":\[\{|"status":"(pending|ready)"/u.test(answer) && before.state !== 'pending')
    found.push('a decided target reads as pending');
  if (/"status":"eligible"/u.test(answer) && before.all > 0)
    found.push('recorded content reads as eligible');
  if (showsOwn(answer) && after.own === 0) found.push('no receipt behind it');
  return found;
}

type Judged = Readonly<{
  operation: Operation;
  answer: string;
  /** The answer of the same request once more. */
  again: string;
  before: Committed;
  after: Committed;
  settled: Committed;
  /** The answer is one that a committed state explains. */
  explained: boolean;
  revoked: boolean;
  /** Another write was committed meanwhile. */
  others: boolean;
}>;
/** What a retry may not say of an attempt under a key. */
function retried({ answer, again, before, after }: Judged) {
  const found: string[] = [];
  if (after.all > 0 && refusal(again)) found.push('a recorded target is refused on retry');
  if (!refusal(answer) && refusal(again) && after.all > before.all) found.push('a retry refuses');
  return found;
}
/** Every fault of one request and its repetition. */
function judge(judged: Judged) {
  const { operation, answer, again, before, after, settled, explained, revoked, others } = judged;
  const found = explained || revoked ? [] : ['matches no committed state'];
  if (operation.keyed && !revoked) found.push(...retried(judged));
  found.push(
    ...untrue(answer, before, after),
    ...untrue(again, after, settled).map(kind => kind + ' on retry')
  );
  if (settled.twice) found.push('a second effect');
  if (!operation.writes && !others && settled.all > before.all) found.push('a read wrote');
  return found;
}

export async function runMatrix(
  open: () => Promise<MatrixCell>,
  operation: Operation,
  { from, during: [first, second], pairs }: Scenario
) {
  const faults: string[] = [];
  const answers = new Set<string>();
  /** Requests during which every change committed at its own statement. */
  let cells = 0;
  /** Requests that ended after the first change and before the statement of the second. */
  const early: string[] = [];
  /** Requests that held up or ruled out a scheduled write, so it did not commit at its statement. */
  const late: string[] = [];
  const steps = second ? [first, second] : [first];
  const compare = wantsFixtureSample();
  const prepared = async (changes: readonly MatrixStep[]) => {
    const cell = await open();
    await runSequentially(changes, async step => {
      await cell.change(step);
      if (cell.late() > 0) throw new Error(`${step} was not committed before the request`);
    });
    return cell;
  };
  // The answers of the same request alone on each state that existed. A read that shows several
  // facts may also see the second change without the first; an attempt must not refuse for that.
  const known = new Map<string, string>();
  const answersOn = async (states: readonly (readonly MatrixStep[])[]) => {
    const found = new Set<string>();
    await runSequentially(states, async state => {
      const name = state.join();
      if (!known.has(name)) {
        const changes = [...from, ...state];
        const answer = plain(await (await prepared(changes)).ask());
        if (compare) recordCell(['alone', changes, answer]);
        known.set(name, answer);
      }
      found.add(known.get(name)!);
    });
    return found;
  };
  /** What a request may answer when only `happened` was committed while it ran. */
  const expected = async (happened: readonly MatrixStep[]) => {
    const states = [[], happened.slice(0, 1), happened];
    return {
      alone: await answersOn(operation.keyed ? states : [...states, happened.slice(1)]),
      // A scheduled write can itself be refused, because it waited for this request.
      unwritten: await answersOn([[], happened.filter(step => !WRITES.has(step))]),
      revoked: [...from, ...happened].includes('revoke'),
      others: happened.some(step => WRITES.has(step)),
    };
  };

  // Before any cell opens: the cells in memory share one store.
  const expectations = [await expected([first]), await expected(steps)];

  /** Runs one cell and returns how many changes were due before the request ended. */
  async function run(i: Place, j: Place) {
    const cell = await prepared(from);
    const before = await cell.receipts();
    const marks: Mark[] = second
      ? [
          [i, first],
          [j, second],
        ]
      : [[i, first]];
    cell.schedule(marks);
    const answer = plain(await cell.ask());
    const fired = cell.fired();
    const delays = fired > 0 ? cell.late() : 0;
    const identity = () => [
      'scheduled',
      from,
      marks.map(([place, step]) => [
        typeof place === 'number' ? place : [place.name, place.text.source, place.text.flags],
        step,
      ]),
      fired,
      delays,
    ];
    if (fired === 0) {
      if (compare) recordCell([...identity(), 'unreached', answer, before]);
      return 0;
    }
    const at = second ? `${placeName(i)}/${placeName(j)}` : placeName(i);
    let status: 'early' | 'late' | 'completed';
    if (fired < steps.length) {
      status = 'early';
      early.push(at);
    } else if (delays > 0) {
      status = 'late';
      late.push(at);
    } else {
      status = 'completed';
      cells += 1;
    }
    // A change that was never due explains no answer.
    const { alone, unwritten, revoked, others } = expectations[Number(fired === steps.length)];
    const after = await cell.receipts();
    const recorded = after.all > 0;
    if (recorded) answers.add(answer);
    cell.schedule([]);
    const again = plain(await cell.ask('replay'));
    // Between two statements an attempt may leave its outcome open. Nothing else may be new.
    const explained =
      (recorded ? alone : unwritten).has(answer) || (operation.keyed && answer === UNKNOWN);
    const settled = await cell.receipts();
    if (compare) recordCell([...identity(), status, answer, again, before, after, settled]);
    const facts = { before, after, settled, explained, revoked, others };
    const found = [...judge({ operation, answer, again, ...facts }), ...cell.faults()];
    faults.push(...found.map(text => `${text} | at ${at}: ${answer} then ${again}`));
    return fired;
  }
  if (typeof pairs === 'object') {
    await runSequentially(pairs, async ([i, j]) => {
      if ((await run(i, j)) === 0) faults.push(`a boundary was never reached | ${placeName(i)}`);
    });
    return recordMatrix({ faults, answers, cells, early, late });
  }
  /** The second change at every later statement, until a request ends before it. */
  async function along(i: number, j: number, fired: number): Promise<void> {
    if (fired === steps.length) await along(i, j + 1, await run(i, j));
  }
  /** The first change at every statement, until a request has no such statement. */
  async function walk(i: number): Promise<void> {
    const fired = await run(i, i);
    if (fired === 0) return;
    if (pairs) await along(i, i + 1, fired);
    await walk(i + 1);
  }
  await walk(1);
  return recordMatrix({ faults, answers, cells, early, late });
}

/** One example and the number of cells for each kind of fault. */
export function summary(faults: readonly string[]) {
  const kinds = new Map<string, { cells: number; example: string }>();
  for (const example of faults) {
    const [kind] = example.split(' | ');
    kinds.set(kind, { example, cells: (kinds.get(kind)?.cells ?? 0) + 1 });
  }
  return Object.fromEntries(kinds);
}
