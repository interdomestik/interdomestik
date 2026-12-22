import { drizzle } from 'drizzle-orm/pg-proxy';
import { hash } from './fixture-facts.server';
import { canonicalVersion } from './mac.server';
import type { MatrixStep } from './recovery-matrix.test-support';
import { at, entity, fixture } from './portal-unit.test-support';

// The store behind the in-memory matrix. It answers each real statement from one snapshot, applies
// the row policies of lists and receipts inside that statement, and runs a scheduled change before
// any chosen statement. PostgreSQL runs the same matrix over the real policies.
type Receipt = Readonly<{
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
type Held = {
  lock: string | null;
  row: boolean;
  lists: StoredList[];
  waiting: { step: MatrixStep; grants: string }[];
};
const FRESH = {
  actor: '',
  clock: at,
  /** The live assignment of the actor for each fixture scope; null once it is revoked. */
  grants: ['grant-0', 'grant-1', 'grant-2'] as (string | null)[],
  lists: [] as StoredList[],
  statements: 0,
  marks: [] as (readonly [number, MatrixStep])[],
  fired: 0,
  faults: [] as string[],
  apply: (_step: MatrixStep) => {},
};
export const store: typeof FRESH & { held: Held | null } = { ...FRESH, held: null };
export const resetStore = (actor: string) =>
  Object.assign(store, FRESH, { actor, held: null, grants: [...FRESH.grants], faults: [] });

const all = () => {
  const staged = store.held?.lists ?? [];
  return [...store.lists.filter(list => !staged.some(({ id }) => id === list.id)), ...staged];
};
/** The list policy: a live assignment of this actor for the exact target. */
const readable = () => all().filter(list => store.grants[list.scope] !== null);
/** The receipt policy: the actor's own, while the assignment it records is live. */
const shown = (list: StoredList, receipt: Receipt | null) =>
  receipt?.by === store.actor && store.grants[list.scope] === receipt.assignment ? receipt : null;

/** A second connection waits for the operation lock and for rows this transaction holds. */
export function change(step: MatrixStep) {
  const { held } = store;
  const writes = step === 'own' || step === 'peer';
  if (held && writes && (held.lists.length > 0 || held.row || (step === 'own' && held.lock)))
    held.waiting.push({ step, grants: String(store.grants) });
  else store.apply(step);
}
export async function transaction<T>(work: (tx: unknown) => Promise<T>) {
  const held: Held = { lock: null, row: false, lists: [], waiting: [] };
  store.held = held;
  try {
    const result = await work(database);
    store.lists = all();
    return result;
  } finally {
    store.held = null;
    // A write that waited and then finds another assignment is refused itself.
    for (const { step, grants } of held.waiting)
      if (step !== 'own' || grants === String(store.grants)) store.apply(step);
  }
}

const place = ({ scope }: StoredList) => fixture.scopes[scope].target;
const ms = String(at.getTime());
const state = (list: StoredList) => list.decided?.outcome ?? 'pending';
const grantRows = () =>
  fixture.scopes.flatMap(({ target }, scope) => {
    const id = store.grants[scope];
    return id === null ? [] : [{ scope, row: [id, entity, target.source, target.sponsor] }];
  });

function assignmentRows(text: string, params: unknown[]) {
  if (/^select "id" from/u.test(text))
    return grantRows()
      .filter(({ row }) => row[2] === params[4] && row[3] === params[5])
      .map(({ row }) => [row[0]]);
  if (!/left join "membership_import_lists"/u.test(text)) return grantRows().map(({ row }) => row);
  const review = /^select [^)]*?"membership_import_lists"."id"/u.test(text.split(' from ')[0]);
  return grantRows().flatMap(({ scope, row }) => {
    const claims = readable().filter(list => list.scope === scope);
    if (claims.length === 0) return [[...row, ...Array(review ? 9 : 8).fill(null)]];
    return claims.map(list => {
      const { origin, year } = place(list);
      return review
        ? [...row, list.id, origin, list.by, year, list.alias, null, null, list.id, null]
        : [...row, list.id, origin, list.by, year, list.alias, null, null, null];
    });
  });
}

/** An assignment ID that an earlier statement returned decides nothing in a later one. */
const bound = (params: unknown[]) =>
  params.filter(param => typeof param === 'string' && /^grant-\d/u.test(param));
const covered = (receipt: Receipt | null, params: unknown[]) =>
  receipt && (bound(params).length === 0 || params.includes(receipt.assignment)) ? receipt : null;

function receiptRows(text: string, params: unknown[]) {
  const deciding = params.includes('decide');
  const visible = all().flatMap(list => {
    const found = covered(shown(list, deciding ? list.decided : list.submitted), params);
    return found ? [{ list, found }] : [];
  });
  if (/"successor"/u.test(text))
    return visible.map(({ list, found }) => {
      const { origin, source, sponsor, year } = place(list);
      const facts = [list.position, list.total, 1, ms, ms, found.outcome, state(list), false];
      return [list.id, entity, origin, source, sponsor, year, ...facts];
    });
  const keyed = visible
    .filter(({ found }) => params.includes(found.key))
    .sort((left, right) => left.list.position - right.list.position);
  if (/^select "membership_import_receipts"."list_id"/u.test(text))
    return keyed.map(({ list }) => [list.id, null, list.by, list.by]);
  return keyed.map(({ list, found }) => {
    const { origin, source, sponsor, term, year, revision } = place(list);
    const target = [origin, source, sponsor, term, year, revision, list.position, list.total];
    const effect = [found.key, found.outcome, found.mac, found.assignment, state(list)];
    return [list.id, list.digest, ...target, '1', canonicalVersion, list.file, ...effect];
  });
}

function listRows(text: string, params: unknown[]) {
  const matching = readable().filter(
    list =>
      [list.digest, list.id].some(fact => params.includes(fact)) ||
      (/"upload_fingerprint" = /u.test(text) && params.includes(list.file)) ||
      (/"upload_key" = /u.test(text) && params.includes(list.key))
  );
  if (/left join "membership_import_receipts"/u.test(text)) {
    const arms = [/"decision" is null/u.test(text), /"decision" is not null/u.test(text)];
    return readable()
      .filter(list => (arms.some(Boolean) ? arms[Number(list.decided !== null)] : true))
      .map(list => {
        const { origin, source, sponsor, year } = place(list);
        const own = covered(shown(list, list.decided), params);
        const facts = [entity, origin, source, sponsor, year, '1', 1, ms, ms];
        const effect = [state(list), own?.outcome ?? null, own?.reason ?? null, 1];
        return [list.id, ...facts, list.decided ? ms : null, ...effect];
      });
  }
  if (/^select "id"/u.test(text)) return matching.slice(0, 1).map(({ id }) => [id]);
  if (/^select "upload_key"/u.test(text)) return matching.slice(0, 1).map(({ key }) => [key]);
  if (/^select "digest"/u.test(text)) return matching.map(({ digest }) => [digest]);
  if (!/^select "origin", "source_key", .*"decision" is null/u.test(text)) return null;
  if (/for update$/u.test(text) && store.held) store.held.row = true;
  return matching
    .filter(list => !list.decided)
    .map(list => {
      const { origin, source, sponsor, term, year, revision } = place(list);
      const target = [origin, source, sponsor, term, year, revision, list.position, list.total];
      return [...target, '1', canonicalVersion, 1, list.by, list.by, list.file];
    });
}

function paymentRows(params: unknown[]) {
  const { row } = fixture.rows[0];
  return readable()
    .filter(list => params.includes(list.id))
    .map(({ alias }) => {
      const ref = 'proof:' + hash(row.email);
      return [1, alias, ref, 'receipt', row.paid_through_date, null, null];
    });
}

function write(text: string, params: unknown[]): unknown[][] | null {
  const held = store.held!;
  const param = (index: number) => String(params[index]);
  if (/^insert into public.membership_import_lists/u.test(text)) {
    const digest = param(14);
    if (all().some(list => list.digest === digest))
      throw Object.assign(new Error('duplicate digest'), { code: '23505' });
    const [id, key, file, by] = [0, 9, 12, 16].map(param);
    const scope = fixture.scopes.findIndex(({ target }) => target.source === params[4]);
    const [position, total] = [Number(params[10]), Number(params[11])];
    const empty = { alias: '', submitted: null, decided: null };
    held.lists.push({ id, key, file, by, scope, digest, position, total, ...empty });
    return [];
  }
  const amend = (id: unknown, patch: Partial<StoredList>) => {
    const list = all().find(item => item.id === id)!;
    held.lists = [...held.lists.filter(item => item.id !== id), { ...list, ...patch }];
  };
  if (/^insert into public.membership_import_rows/u.test(text)) {
    amend(params[3], { alias: param(7) });
    return [];
  }
  if (/^insert into "membership_import_receipts"/u.test(text)) {
    const columns = [...text.split(' values ')[0].matchAll(/"(\w+)"/gu)].slice(1);
    const given = [...text.split(' values ')[1].matchAll(/\$(\d+)|default|null/gu)];
    const fact = (name: string) => {
      const index = columns.findIndex(([, column]) => column === name);
      return given[index]?.[1] ? params[Number(given[index][1]) - 1] : null;
    };
    const facts = ['actor_id', 'operation_key', 'assignment_id', 'request_mac', 'outcome'];
    const [by, key, assignment, mac, outcome] = facts.map(name => String(fact(name)));
    const receipt = { by, key, assignment, mac, outcome, reason: null };
    amend(
      fact('list_id'),
      fact('operation') === 'decide' ? { decided: receipt } : { submitted: receipt }
    );
    return [];
  }
  if (/^update "membership_import_lists" set "decision"/u.test(text))
    return readable()
      .filter(list => params.includes(list.id) && !list.decided)
      .map(({ id }) => [id]);
  return /^(insert into ("audit_log"|public.membership_prior_paid_list_revisions)|set constraints)/u.test(
    text
  )
    ? []
    : null;
}

function read(text: string, params: unknown[]): unknown[][] | null {
  if (/as operation_lock/u.test(text)) {
    store.held!.lock = String(params[0]);
    return [[null]];
  }
  // Skips the revocation subquery of the current state and the `from` of `extract`.
  const [, table] = / from "(?!membership_prior_paid)(\w+)"(?!\.)/u.exec(text) ?? [];
  const { sponsor, year } = fixture.scopes[2].target;
  if (table === 'user') return [[store.clock.toISOString(), String(store.clock.getTime())]];
  if (table === 'legal_entities') return [[entity]];
  if (table === 'sponsor_contract_years') return [[year, entity, sponsor, 2]];
  if (table === 'membership_import_assignments') return assignmentRows(text, params);
  if (table === 'membership_import_receipts') return receiptRows(text, params);
  if (table === 'membership_import_rows') return paymentRows(params);
  return table === 'membership_import_lists' ? listRows(text, params) : null;
}

const database = drizzle(async (text, params) => {
  store.statements += 1;
  for (const [statement, step] of store.marks)
    if (statement === store.statements) {
      store.fired += 1;
      change(step);
    }
  const reads = /^\(?select/u.test(text);
  if (reads && bound(params).length > 0)
    store.faults.push('binds an assignment | ' + text.slice(-90));
  const rows = reads ? read(text, params) : write(text, params);
  // A statement the store does not know has no proof here, so the matrix fails.
  if (!rows) store.faults.push('unknown statement | ' + text.slice(0, 160));
  return { rows: rows ?? [] };
});
