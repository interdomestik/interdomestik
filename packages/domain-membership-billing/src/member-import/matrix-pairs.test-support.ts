import { expect } from 'vitest';
import { COMMAND } from './matrix-boundaries.test-support';
import { runMatrix, type MatrixCell, type MatrixStep } from './recovery-matrix.test-support';

// Two changes at two named boundaries of each command, the same in memory and on PostgreSQL. The
// pairs whose attempt ends before the second boundary are named here; every other pair is real.
type Named = Readonly<{
  portal: 'staff' | 'review';
  operation: keyof typeof COMMAND;
  during: readonly [MatrixStep, MatrixStep];
  /** Pairs during which both changes committed at their boundary. */
  real: number;
  early: readonly string[];
}>;
/** A replaced assignment stops a submission at its next check, or at its receipt. */
const SUBMIT_REPLACED = [
  ...['lock/list', 'lock/receipt', 'lock/check'],
  ...['upload/check', 'list/check', 'receipt/check'],
];
/** A decision checks its assignment once more after it locked the list. */
const DECIDE_REPLACED = [
  ...['lock/decision', 'lock/receipt', 'lock/check'],
  ...['target/decision', 'target/receipt', 'target/check'],
  ...['decision/check', 'receipt/check'],
];
export const NAMED: readonly Named[] = [
  {
    portal: 'staff',
    operation: 'submit',
    during: ['replace', 'own'],
    real: 4,
    early: SUBMIT_REPLACED,
  },
  {
    portal: 'staff',
    operation: 'submit',
    during: ['replace', 'peer'],
    real: 4,
    early: SUBMIT_REPLACED,
  },
  // A commit under the same key before the lock is the recorded upload, so nothing is written.
  {
    portal: 'staff',
    operation: 'submit',
    during: ['own', 'replace'],
    real: 8,
    early: ['lock/list', 'lock/receipt'],
  },
  {
    portal: 'review',
    operation: 'decide',
    during: ['replace', 'own'],
    real: 2,
    early: DECIDE_REPLACED,
  },
  {
    portal: 'review',
    operation: 'decide',
    during: ['replace', 'peer'],
    real: 2,
    early: DECIDE_REPLACED,
  },
  {
    portal: 'review',
    operation: 'decide',
    during: ['own', 'replace'],
    real: 7,
    early: ['lock/target', 'lock/decision', 'lock/receipt'],
  },
];

type OpenNamed = (portal: Named['portal'], operation: Named['operation']) => Promise<MatrixCell>;
/** Runs every pair of named boundaries and fails on any other set of real pairs and early ends. */
export async function namedPairs(open: OpenNamed) {
  const faults: string[] = [];
  let cells = 0;
  for (const { portal, operation, during, real, early } of NAMED) {
    const all = COMMAND[operation];
    const pairs = all.flatMap((first, index) =>
      all.slice(index + 1).map(second => [first, second] as const)
    );
    const label = `${operation} ${during.join(', ')}`;
    const command = { keyed: true, writes: true };
    const found = await runMatrix(() => open(portal, operation), command, {
      from: [],
      during,
      pairs,
    });
    expect({ real: found.cells, early: found.early }, label).toEqual({ real, early });
    cells += found.cells;
    faults.push(...found.faults.map(fault => `${label} ${fault}`));
  }
  return { cells, faults };
}
