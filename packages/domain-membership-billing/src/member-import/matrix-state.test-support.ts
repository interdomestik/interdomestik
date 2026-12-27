import { follow } from './matrix-boundaries.test-support';
import { at } from './portal-unit.test-support';
import type { MatrixStep } from './__tests__/recovery-matrix.test-support';

// What the store behind the in-memory matrix holds: the lists with their receipts, the live
// assignments, and the locks of the one open transaction. `matrix-store` answers from it.
export type Receipt = Readonly<{
  by: string;
  key: string;
  assignment: string;
  mac: string;
  outcome: string;
  reason: string | null;
}>;
export type StoredList = Readonly<{
  id: string;
  scope: number;
  digest: string;
  key: string;
  file: string;
  by: string;
  position: number;
  total: number;
  alias: string;
  submitted: Receipt | null;
  decided: Receipt | null;
}>;
export type Written = Readonly<{ id: string; operation: 'submit' | 'decide' }>;
/** The operation lock a write takes and the digests of its lists. */
type Claim = Readonly<{ lock: string; digests: readonly string[] }>;
export type Held = {
  /** Advisory locks, which last until the transaction ends. */
  locks: string[];
  /** Digests of the lists locked for update. */
  rows: string[];
  lists: StoredList[];
  /** Writes whose deferred constraint trigger has not run yet. */
  deferred: Written[];
  waiting: { step: MatrixStep; grants: string }[];
};
const FRESH = {
  actor: '',
  clock: at,
  /** The live assignment of the actor for each fixture scope; null once it is revoked. */
  grants: ['grant-0', 'grant-1', 'grant-2'] as (string | null)[],
  /** Revoked assignments of the actor during the test, by scope. */
  ended: [] as (readonly [scope: number, id: string])[],
  lists: [] as StoredList[],
  statements: 0,
  /** Says which scheduled changes are due before a statement. */
  follow: follow([]),
  fired: 0,
  /** Scheduled writes that had to wait for this request. */
  waited: 0,
  /** Scheduled changes that did not commit where they were due, waiting ones included. */
  late: 0,
  /** The SQLSTATE of each refused effect. */
  refused: [] as string[],
  faults: [] as string[],
  /** Every statement that names assignments, as the driver sent it. */
  reads: [] as (readonly [text: string, params: readonly unknown[]])[],
  /** Commits a change; false when it had no effect. */
  apply: (_step: MatrixStep): boolean => false,
  /** What a write by the actor or a peer would lock if it started now. */
  claim: (_step: MatrixStep): Claim => ({ lock: '', digests: [] }),
};
export const store: typeof FRESH & { held: Held | null } = { ...FRESH, held: null };
export const resetStore = (actor: string) =>
  Object.assign(store, FRESH, {
    actor,
    held: null,
    follow: follow([]),
    grants: [...FRESH.grants],
    ended: [],
    lists: [],
    refused: [],
    faults: [],
    reads: [],
  });
/** Revokes the live assignment of a scope and, for a replacement, grants another one. */
export function endGrant(scope: number, replace: boolean) {
  const id = store.grants[scope];
  if (id === null) return false;
  store.ended = [...store.ended, [scope, id]];
  store.grants[scope] = replace ? `grant-new-${store.ended.length}` : null;
  return true;
}

export const all = () => {
  const staged = store.held?.lists ?? [];
  return [...store.lists.filter(list => !staged.some(({ id }) => id === list.id)), ...staged];
};
/** The list policy: a live assignment of this actor for the exact target. */
export const readable = () => all().filter(list => store.grants[list.scope] !== null);
/** The receipt policy: the actor's own, while the assignment it records is live. */
export const shown = (list: StoredList, receipt: Receipt | null) =>
  receipt?.by === store.actor && store.grants[list.scope] === receipt.assignment ? receipt : null;

/**
 * A second connection waits only for what PostgreSQL would make it wait for: the operation lock of
 * the same key, a list this transaction inserted with the same digest, or one it holds for update.
 */
function waits(held: Held, { lock, digests }: Claim) {
  const taken = new Set([...held.rows, ...held.lists.map(list => list.digest)]);
  return held.locks.includes(lock) || digests.some(digest => taken.has(digest));
}
export function change(step: MatrixStep) {
  const { held } = store;
  const writes = step === 'own' || step === 'peer';
  if (held && writes && waits(held, store.claim(step))) {
    store.waited += 1;
    store.late += 1;
    held.waiting.push({ step, grants: String(store.grants) });
  } else if (!store.apply(step)) store.late += 1;
}
/** PostgreSQL refuses an effect with this SQLSTATE. */
export function refuse(code: string, message: string): never {
  store.refused.push(code);
  throw Object.assign(new Error(message), { code });
}
