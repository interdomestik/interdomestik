import { describe, expect, it, vi } from 'vitest';
import { reviewCell, staffCell } from './matrix-cells.test-support';
import { namedPairs } from './__tests__/matrix-pairs.test-support';
import { BROKER, DIRECT, installPortalEnvironment } from './portal-unit.test-support';
import {
  runMatrix,
  showsOwn,
  summary,
  type MatrixStep,
  type Operation,
  type Scenario,
} from './__tests__/recovery-matrix.test-support';

vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: async (
    _authority: unknown,
    work: (tx: unknown) => Promise<unknown>
  ) => (await import('./matrix-store.test-support')).transaction(work),
}));
installPortalEnvironment();

const read: Operation = { keyed: false, writes: false };
const attempt: Operation = { keyed: true, writes: false };
const command: Operation = { keyed: true, writes: true };
const STAFF = { list: read, preview: read, renew: attempt, submit: command, outcome: attempt };
const REVIEW = {
  list: read,
  load: read,
  prepare: read,
  renew: attempt,
  decide: command,
  outcome: attempt,
};
/** Each entry pairs the own case with the same case by a peer, which must read alike. */
const by = (from: MatrixStep[], during: Scenario['during'], pairs = false) =>
  (['own', 'peer'] as const).map((who): Scenario => {
    const swap = (step: MatrixStep) => (step === 'own' ? who : step);
    const [first, second] = during;
    return {
      from: from.map(swap),
      during: second ? [swap(first), swap(second)] : [swap(first)],
      pairs,
    };
  });
const SCENARIOS: Record<string, Scenario[]> = {
  'recorded, then replaced': by(['own'], ['replace']),
  'recorded, then revoked': by(['own'], ['revoke']),
  'recorded and hidden, then replaced': by(['own', 'replace'], ['replace']),
  'recorded meanwhile': by([], ['own']),
  'recorded and replaced meanwhile': by([], ['own', 'replace'], true),
  'replaced, then recorded meanwhile': by([], ['replace', 'own'], true),
  'only replaced': [{ from: [], during: ['replace'] }],
  'only revoked': [{ from: [], during: ['revoke'] }],
};
const TOGETHER = Object.fromEntries(
  Object.entries(SCENARIOS).map(([name, cases]) => [
    name,
    cases.map(item => ({ ...item, pairs: false })),
  ])
);
const EXPIRY = {
  'recorded, then expired': by(['own'], ['expire']),
  'recorded and hidden, then expired': by(['own', 'replace'], ['expire']),
  'recorded and expired meanwhile': by([], ['own', 'expire']),
};
const lf = (bytes: Uint8Array) =>
  new TextEncoder().encode(new TextDecoder().decode(bytes).replaceAll('\r\n', '\n'));
const PORTALS = [
  ['staff, one group', staffCell([DIRECT], [DIRECT]), STAFF, { ...SCENARIOS, ...EXPIRY }],
  ['staff, a peer in another encoding', staffCell([DIRECT], [DIRECT], lf), STAFF, EXPIRY],
  [
    'staff, a peer with the second group only',
    staffCell([DIRECT, BROKER], [1, BROKER]),
    STAFF,
    TOGETHER,
  ],
  ['review', reviewCell, REVIEW, SCENARIOS],
] as const;

const total = { cells: 0, early: 0, late: 0 };
const count = ({ cells, early, late }: Awaited<ReturnType<typeof runMatrix>>) => {
  total.cells += cells;
  total.early += early.length;
  total.late += late.length;
};
describe.each(PORTALS)('%s: a change before every statement', (_name, open, operations, cases) => {
  describe.each(Object.entries(operations))('%s', (name, operation) => {
    it.each(Object.entries(cases))(
      '%s',
      async (_case, [own, theirs]) => {
        const mine = await runMatrix(() => open(name), operation, own);
        count(mine);
        expect(mine.cells + mine.late.length).toBeGreaterThan(0);
        const faults = [...mine.faults];
        if (theirs) {
          const others = await runMatrix(() => open(name), operation, theirs);
          count(others);
          faults.push(...others.faults);
          // Without a visible receipt no answer may exist for an own record only.
          for (const answer of mine.answers)
            if (!showsOwn(answer) && !others.answers.has(answer))
              faults.push('tells own from peer | ' + answer);
        }
        expect(summary(faults)).toEqual({});
      },
      180_000
    );
  });
});
it('commits both changes at every reachable pair of named boundaries', async () => {
  const { faults } = await namedPairs((portal, name) =>
    portal === 'staff' ? staffCell([DIRECT], [DIRECT])(name) : reviewCell(name)
  );
  expect(summary(faults)).toEqual({});
}, 180_000);
it('ran the matrix', () => {
  process.stdout.write(`recovery matrix: ${JSON.stringify(total)}\n`);
  expect(total).toEqual({ cells: 8246, early: 656, late: 2538 });
});
