import { runSequentially } from '../../../../database/test/in-order';
import { expect } from 'vitest';
import { COMMAND } from '../matrix-boundaries.test-support';
import { runMatrix, type MatrixCell, type MatrixStep } from './recovery-matrix.test-support';
import { timedGroup } from './wp18-timing.test-support';

// Two changes at two named boundaries of each command, the same in memory and on PostgreSQL. The
// pairs that end before the second boundary, or whose write waits, are named here; the rest is real.
type Named = Readonly<{
  portal: 'staff' | 'review';
  operation: keyof typeof COMMAND;
  during: readonly [MatrixStep, MatrixStep];
  /** Pairs during which both changes committed at their boundary. */
  real: number;
  /** Pairs whose write waited for the attempt, so it did not commit at its boundary. */
  late: readonly string[];
  early: readonly string[];
}>;
/** A replaced assignment stops a submission at its next check, or at its receipt. */
const SUBMIT_REPLACED = [
  'lock/list',
  'lock/receipt',
  'lock/check',
  'upload/check',
  'list/check',
  'receipt/check',
];
/** A decision checks its assignment once more after it locked the list. */
const DECIDE_REPLACED = [
  'lock/decision',
  'lock/receipt',
  'lock/check',
  'target/decision',
  'target/receipt',
  'target/check',
  'decision/check',
  'receipt/check',
];
/** After its insert or its lock a command holds up every other write of the same content. */
const SUBMIT_HELD = ['upload/receipt', 'list/receipt'];
export const NAMED: readonly Named[] = [
  ...(['own', 'peer'] as const).flatMap((who): Named[] => [
    {
      portal: 'staff',
      operation: 'submit',
      during: ['replace', who],
      real: 2,
      late: SUBMIT_HELD,
      early: SUBMIT_REPLACED,
    },
    {
      portal: 'review',
      operation: 'decide',
      during: ['replace', who],
      real: 1,
      late: ['decision/receipt'],
      early: DECIDE_REPLACED,
    },
  ]),
  // The same key waits for the lock. Before it, the commit is the recorded upload.
  {
    portal: 'staff',
    operation: 'submit',
    during: ['own', 'replace'],
    real: 2,
    late: [
      'upload/list',
      'upload/receipt',
      'upload/check',
      'list/receipt',
      'list/check',
      'receipt/check',
    ],
    early: ['lock/list', 'lock/receipt'],
  },
  // Another key does not wait, and its content then ends the attempt.
  {
    portal: 'staff',
    operation: 'submit',
    during: ['peer', 'replace'],
    real: 1,
    late: ['receipt/check'],
    early: [
      'lock/list',
      'lock/receipt',
      'lock/check',
      'upload/list',
      'upload/receipt',
      'upload/check',
      'list/receipt',
      'list/check',
    ],
  },
  // The same key waits for the lock. Before it, the commit is the recorded decision.
  {
    portal: 'review',
    operation: 'decide',
    during: ['own', 'replace'],
    real: 1,
    late: [
      'target/decision',
      'target/receipt',
      'target/check',
      'decision/receipt',
      'decision/check',
      'receipt/check',
    ],
    early: ['lock/target', 'lock/decision', 'lock/receipt'],
  },
  // Another key waits for the locked list. Before that lock, its decision ends the attempt.
  {
    portal: 'review',
    operation: 'decide',
    during: ['peer', 'replace'],
    real: 0,
    late: ['decision/receipt', 'decision/check', 'receipt/check'],
    early: [
      'lock/target',
      'lock/decision',
      'lock/receipt',
      'lock/check',
      'target/decision',
      'target/receipt',
      'target/check',
    ],
  },
];

type OpenNamed = (portal: Named['portal'], operation: Named['operation']) => Promise<MatrixCell>;
/** Runs every pair of named boundaries and fails on any other set of real pairs and early ends. */
export async function namedPairs(open: OpenNamed) {
  const faults: string[] = [];
  let cells = 0;
  let waited = 0;
  await runSequentially(NAMED, async ({ portal, operation, during, real, late, early }) => {
    const all = COMMAND[operation];
    const pairs = all.flatMap((first, index) =>
      all.slice(index + 1).map(second => [first, second] as const)
    );
    const label = `${operation} ${during.join(', ')}`;
    const command = { keyed: true, writes: true };
    const found = await timedGroup(
      'matrix',
      `named/${portal}/${operation}/${during.join('+')}`,
      () => runMatrix(() => open(portal, operation), command, { from: [], during, pairs })
    );
    const outcome = { real: found.cells, late: found.late, early: found.early };
    expect(outcome, label).toEqual({ real, late, early });
    waited += late.length;
    cells += found.cells;
    faults.push(...found.faults.map(fault => `${label} ${fault}`));
  });
  return { cells, late: waited, faults };
}
