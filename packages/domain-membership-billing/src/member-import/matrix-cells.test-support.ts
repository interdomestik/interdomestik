import { prepareGroups, submissionMac } from './evidence.server';
import { fixtureSheet } from './fixture.server';
import { follow } from './matrix-boundaries.test-support';
import { change, endGrant, resetStore, store, type StoredList } from './matrix-store.test-support';
import {
  at,
  authorityOf,
  context,
  DIRECT,
  entity,
  fixture,
  peer,
  scope,
  staff,
  tenant,
} from './portal-unit.test-support';
import { decisionMac } from './protocol.server';
import type { MatrixCell } from './__tests__/recovery-matrix.test-support';
import { openImportReviewPortal } from './review.server';
import { openStaffImportPortal } from './staff.server';

// One prepared request per cell over the in-memory store, with the real portals. A test file that
// opens a cell replaces the principal transaction by `transaction` of the store.
type Ask = MatrixCell['ask'];
export type Open = (operation: string) => Promise<MatrixCell>;
const expired = new Date('2041-01-02T09:00:00Z');

function cellOf(
  ask: Ask,
  commit: (by: string) => boolean,
  actor: string,
  other: string
): MatrixCell {
  store.apply = step => {
    if (step === 'own' || step === 'peer') return commit(step === 'own' ? actor : other);
    // The target of the last list is the one that shows a partly hidden receipt set.
    if (step !== 'expire') return endGrant(store.lists.at(-1)?.scope ?? 0, step === 'replace');
    store.clock = expired;
    return true;
  };
  const receipts = () => {
    const found = store.lists.flatMap(list =>
      [actor === staff ? list.submitted : list.decided].flatMap(receipt => receipt ?? [])
    );
    const digests = new Set(store.lists.map(list => list.digest));
    return Promise.resolve({
      own: found.filter(({ by }) => by === actor).length,
      all: found.length,
      twice: digests.size < store.lists.length,
      state: store.lists.find(list => list.decided)?.decided?.outcome ?? 'pending',
    });
  };
  return {
    ask,
    change: step => {
      change(step);
      return Promise.resolve();
    },
    schedule: marks =>
      Object.assign(store, { follow: follow(marks), statements: 0, fired: 0, waited: 0, late: 0 }),
    fired: () => store.fired,
    late: () => store.late,
    receipts,
    faults: () => store.faults,
  };
}
/** The lock key of `lockOperation`: another operation or another key is another lock. */
const lockOf = (operation: 'submit' | 'decide', key: string) =>
  JSON.stringify(['wp18', tenant, operation, key]);
function must<T>(result: { ok: boolean; value?: T }): T {
  if (!result.ok || !result.value) throw new Error(JSON.stringify(result));
  return result.value;
}

/** `theirs` is the sheet a peer commits; it shares at least one group with the request. */
export const staffCell =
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
    /** An identical request keeps its key only under the assignments it was prepared with. */
    const keyOf = (by: string) => {
      const moved = store.grants.some((grant, index) => grant !== first[index]);
      if (by === peer) return 'peer-key';
      return moved ? 'second-key' : key;
    };
    store.claim = step => {
      const by = step === 'peer' ? peer : staff;
      const { groups } = sheets[Number(by === peer)];
      return { lock: lockOf('submit', keyOf(by)), digests: groups.map(({ digest }) => digest) };
    };
    const commit = (by: string) => {
      const { file, groups } = sheets[Number(by === peer)];
      const used = keyOf(by);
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
      return !taken;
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

export const reviewCell: Open = async operation => {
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
  const keyOf = (by: string) => {
    if (by !== actor) return 'peer-key';
    return store.grants[0] === 'grant-0' ? key : 'second-key';
  };
  store.claim = step => ({
    lock: lockOf('decide', keyOf(step === 'own' ? actor : 'peer')),
    digests: [digest],
  });
  const commit = (by: string) => {
    const [list] = store.lists;
    if (list.decided) return false;
    const [assignment] = by === actor ? store.grants : ['peer-grant'];
    if (assignment === null) return false;
    const used = keyOf(by);
    const s = { ...scope(), actor: by, role: 'tenant_admin' as const };
    const mac = decisionMac(s, { operation: 'decide', ...chosen, key: used, digest });
    const decided = { by, key: used, assignment, mac, outcome: 'approved', reason: null };
    store.lists = [{ ...list, decided }];
    return true;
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
