import { describe, expect, it, vi } from 'vitest';
import { prepareGroups, submissionMac } from './evidence.server';
import { fixtureSheet } from './fixture.server';
import { change, resetStore, store, type StoredList } from './matrix-store.test-support';
import {
  at,
  authorityOf,
  BROKER,
  context,
  DIRECT,
  entity,
  fixture,
  installPortalEnvironment,
  peer,
  scope,
  staff,
} from './portal-unit.test-support';
import { decisionMac } from './protocol.server';
import {
  runMatrix,
  showsOwn,
  summary,
  type MatrixCell,
  type MatrixStep,
  type Operation,
  type Scenario,
} from './recovery-matrix.test-support';
import { openImportReviewPortal } from './review.server';
import { openStaffImportPortal } from './staff.server';

vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: async (
    _authority: unknown,
    work: (tx: unknown) => Promise<unknown>
  ) => (await import('./matrix-store.test-support')).transaction(work),
}));
installPortalEnvironment();

type Ask = MatrixCell['ask'];
type Open = (operation: string) => Promise<MatrixCell>;
const expired = new Date('2041-01-02T09:00:00Z');

function cellOf(ask: Ask, commit: (by: string) => void, actor: string, other: string): MatrixCell {
  store.apply = step => {
    if (step === 'own' || step === 'peer') commit(step === 'own' ? actor : other);
    else if (step === 'expire') store.clock = expired;
    // The target of the last list is the one that shows a partly hidden receipt set.
    else store.grants[store.lists.at(-1)?.scope ?? 0] = step === 'revoke' ? null : 'grant-9';
  };
  const receipts = async () => {
    const found = store.lists.flatMap(list =>
      [actor === staff ? list.submitted : list.decided].flatMap(receipt => receipt ?? [])
    );
    const digests = new Set(store.lists.map(list => list.digest));
    return {
      own: found.filter(({ by }) => by === actor).length,
      all: found.length,
      twice: digests.size < store.lists.length,
    };
  };
  return {
    ask,
    change: async step => change(step),
    schedule: marks => Object.assign(store, { marks, statements: 0, fired: 0 }),
    fired: () => store.fired,
    receipts,
    faults: () => store.faults,
  };
}
function must<T>(result: { ok: boolean; value?: T }): T {
  if (!result.ok || !result.value) throw new Error(JSON.stringify(result));
  return result.value;
}

/** `theirs` is the sheet a peer commits; it shares at least one group with the request. */
const staffCell =
  (rows: number[], theirs: number[], encoded = (bytes: Uint8Array) => bytes): Open =>
  async operation => {
    resetStore(staff);
    const bytes = fixtureSheet(fixture, ...rows);
    const portal = openStaffImportPortal(context())!;
    const upload = { entity, bytes, predecessor: null };
    const preview = must(await portal.preview({ mode: 'new', ...upload }));
    if (preview.status !== 'eligible') throw new Error(preview.status);
    const { key, intent, proof } = preview;
    const retained = { ...upload, key, intent };
    const sheets = await Promise.all(
      [bytes, encoded(fixtureSheet(fixture, ...theirs))].map(async sheet => ({
        file: scope().mac('file', sheet),
        groups: await prepareGroups(scope(), sheet, at),
      }))
    );
    const first = [...store.grants];
    const commit = (by: string) => {
      const { file, groups } = sheets[Number(by === peer)];
      const moved = store.grants.some((grant, index) => grant !== first[index]);
      const other = by === peer ? 'peer-key' : 'second-key';
      const used = by === staff && !moved ? key : other;
      const mac = submissionMac(
        { ...scope(), actor: by },
        used,
        file,
        groups,
        groups.map(() => null)
      );
      const lists = groups.map(
        ({ digest, target, rows: [{ alias }], position, total }): StoredList => {
          const index = fixture.scopes.findIndex(item => item.target.source === target.source);
          const assignment = by === staff ? String(store.grants[index]) : 'peer-grant';
          const submitted = { by, key: used, assignment, mac, outcome: 'submitted', reason: null };
          const list = { id: `${by}-${position}`, scope: index, digest, key: used, file, by };
          return { ...list, position, total, alias, submitted, decided: null };
        }
      );
      const taken = store.lists.some(({ digest }) => lists.some(list => list.digest === digest));
      if (!taken) store.lists = [...store.lists, ...lists];
    };
    const operations: Record<string, Ask> = {
      list: () => portal.list({ page: 1 }),
      preview: () => portal.preview({ mode: 'new', ...upload }),
      renew: () => portal.preview({ mode: 'renew', ...retained }),
      submit: () => portal.submit({ ...retained, proof, verified: true }),
      outcome: () => portal.outcome(retained),
    };
    return cellOf(operations[operation], commit, staff, peer);
  };

const reviewCell: Open = async operation => {
  const actor = 'delegate';
  resetStore(actor);
  const [group] = await prepareGroups(scope(), fixtureSheet(fixture, DIRECT), at);
  const { digest, rows, position, total } = group;
  const listId = 'list-1';
  const pending = { id: listId, scope: 0, digest, key: 'upload', file: 'f'.repeat(64), by: staff };
  const [{ alias }] = rows;
  store.lists = [{ ...pending, position, total, alias, submitted: null, decided: null }];
  const portal = openImportReviewPortal(context('session-a', authorityOf(actor, 'tenant_admin')))!;
  const target = { entity, listId };
  const chosen = { ...target, choice: 'approved' as const };
  const loaded = must(await portal.review({ mode: 'load', ...target }));
  if (loaded.status !== 'pending') throw new Error(loaded.status);
  const { view } = loaded;
  const ready = must(await portal.review({ mode: 'prepare', ...chosen, view }));
  if (ready.status !== 'ready') throw new Error(ready.status);
  const { key, intent, proof } = ready;
  const retained = { ...chosen, key, intent };
  const commit = (by: string) => {
    const [list] = store.lists;
    if (list.decided) return;
    const [assignment] = by === actor ? store.grants : ['peer-grant'];
    if (assignment === null) return;
    const other = by === actor ? 'second-key' : 'peer-key';
    const used = assignment === 'grant-0' ? key : other;
    const s = { ...scope(), actor: by, role: 'tenant_admin' as const };
    const mac = decisionMac(s, { operation: 'decide', ...chosen, key: used, digest });
    const decided = { by, key: used, assignment, mac, outcome: 'approved', reason: null };
    store.lists = [{ ...list, decided }];
  };
  const operations: Record<string, Ask> = {
    list: () => portal.list({ pendingPage: 1, historyPage: 1 }),
    load: () => portal.review({ mode: 'load', ...target }),
    prepare: () => portal.review({ mode: 'prepare', ...chosen, view }),
    renew: () => portal.review({ mode: 'renew', ...retained }),
    decide: () => portal.decide({ ...retained, proof, confirmed: true }),
    outcome: () => portal.outcome(retained),
  };
  return cellOf(operations[operation], commit, actor, 'other-delegate');
};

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
  'replaced, then recorded meanwhile': by([], ['replace', 'own']),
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

let total = 0;
describe.each(PORTALS)('%s: a change before every statement', (_name, open, operations, cases) => {
  describe.each(Object.entries(operations))('%s', (name, operation) => {
    it.each(Object.entries(cases))(
      '%s',
      async (_case, [own, theirs]) => {
        const mine = await runMatrix(() => open(name), operation, own);
        total += mine.cells;
        expect(mine.cells).toBeGreaterThan(0);
        const faults = [...mine.faults];
        if (theirs) {
          const others = await runMatrix(() => open(name), operation, theirs);
          total += others.cells;
          faults.push(...others.faults);
          // Without a visible receipt no answer may exist for an own record only.
          for (const answer of mine.answers)
            if (!showsOwn(answer) && !others.answers.has(answer))
              faults.push('tells own from peer | ' + answer);
        }
        expect(summary(faults)).toEqual({});
      },
      60_000
    );
  });
});
it('ran the matrix', () => {
  process.stdout.write(`recovery matrix cells: ${total}\n`);
  expect(total).toBeGreaterThan(5000);
});
