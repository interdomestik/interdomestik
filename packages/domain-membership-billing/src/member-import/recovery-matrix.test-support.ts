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
  ask(): Promise<Answer>;
  /** Commits a change on another connection. */
  change(step: MatrixStep): Promise<void>;
  /** Counts statements of `ask` from one and commits each change before the statement it names. */
  schedule(marks: readonly (readonly [number, MatrixStep])[]): void;
  fired(): number;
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
  pairs?: boolean | readonly (readonly [number, number])[];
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
  ...['key', 'intent', 'proof', 'view', 'expiresAt', 'listId'],
  ...['submittedAt', 'verifiedAt', 'decidedAt', 'entity', 'id'],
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

export async function runMatrix(
  open: () => Promise<MatrixCell>,
  operation: Operation,
  { from, during: [first, second], pairs }: Scenario
) {
  const faults: string[] = [];
  const answers = new Set<string>();
  let cells = 0;
  const steps = second ? [first, second] : [first];
  const revoked = [...from, ...steps].includes('revoke');
  const prepared = async (changes: readonly MatrixStep[]) => {
    const cell = await open();
    for (const step of changes) await cell.change(step);
    return cell;
  };
  // The answers of the same request alone on each state that existed. A read that shows several
  // facts may also see the second change without the first; an attempt must not refuse for that.
  const answersOn = async (states: readonly (readonly MatrixStep[])[]) => {
    const found = new Set<string>();
    for (const state of states) found.add(plain(await (await prepared([...from, ...state])).ask()));
    return found;
  };
  const alone = await answersOn([[], [first], steps, ...(operation.keyed ? [] : [steps.slice(1)])]);
  // A scheduled write can itself be refused, because it waited for this request.
  const unwritten = await answersOn([[], steps.filter(step => !WRITES.has(step))]);

  /** Runs one cell. False when the operation ended before the first change. */
  async function run(i: number, j: number) {
    const cell = await prepared(from);
    const before = await cell.receipts();
    cell.schedule(
      second
        ? [
            [i, first],
            [j, second],
          ]
        : [[i, first]]
    );
    const answer = plain(await cell.ask());
    const fired = cell.fired();
    if (fired === 0) return 0;
    cells += 1;
    const after = await cell.receipts();
    const recorded = after.all > 0;
    if (recorded) answers.add(answer);
    cell.schedule([]);
    const again = plain(await cell.ask());
    const fault = (text: string) => faults.push(`${text} | at ${i}/${j}: ${answer} then ${again}`);
    // Between two statements an attempt may leave its outcome open. Nothing else may be new.
    const known =
      (recorded ? alone : unwritten).has(answer) || (operation.keyed && answer === UNKNOWN);
    if (!known && !revoked) fault('matches no committed state');
    if (operation.keyed && !revoked) {
      if (recorded && refusal(again)) fault('a recorded target is refused on retry');
      if (!refusal(answer) && refusal(again) && after.all > before.all) fault('a retry refuses');
    }
    const settled = await cell.receipts();
    untrue(answer, before, after).forEach(fault);
    untrue(again, after, settled).forEach(kind => fault(kind + ' on retry'));
    if (settled.twice) fault('a second effect');
    const others = steps.some(step => WRITES.has(step));
    if (!operation.writes && !others && settled.all > before.all) fault('a read wrote');
    cell.faults().forEach(fault);
    return fired;
  }
  if (typeof pairs === 'object') {
    for (const [i, j] of pairs) await run(i, j);
    return { faults, answers, cells };
  }
  for (let i = 1; ; i += 1) {
    let fired = await run(i, i);
    if (fired === 0) break;
    for (let j = i + 1; pairs && fired === steps.length; j += 1) fired = await run(i, j);
  }
  return { faults, answers, cells };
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
