import { drizzle } from 'drizzle-orm/pg-proxy';
import { beforeEach, vi } from 'vitest';

// One simulated target for both portals: the real portals, commands and queries over a store whose
// receipts follow the recorded assignment. A step runs before a chosen transaction, so a test can
// commit an attempt or replace the assignment between any two reads. PostgreSQL proves the SQL.
type Recorded = Readonly<{
  by: string;
  key: string;
  assignment: string;
  mac: string;
  outcome: string;
  reason: string | null;
}>;
const store = vi.hoisted(() => ({
  db: null as unknown,
  clock: null as Date | null,
  assignment: 'grant-1',
  transactions: 0,
  steps: new Map<number, () => void>(),
  digest: '',
  file: '',
  upload: null as null | object,
  decision: null as null | object,
}));
vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: (_authority: unknown, work: (tx: unknown) => Promise<unknown>) => {
    store.transactions += 1;
    store.steps.get(store.transactions)?.();
    return work(store.db);
  },
}));
vi.mock('./access.server', async original => ({
  ...(await original<typeof import('./access.server')>()),
  principal: (_tx: unknown, s: Scope) => {
    const now = store.clock ?? at;
    if (s.portal)
      s.portal.population = population({
        at: now,
        assignments: [{ ...grantFor(0), id: store.assignment }, grantFor(1), grantFor(2)],
        reservations: store.upload ? [claim(DIRECT)] : [],
      });
    return Promise.resolve({ at: now, instant: now.toISOString() });
  },
  lockOperation: () => Promise.resolve(),
}));

import { canonicalVersion } from './mac.server';
import {
  at,
  claim,
  DIRECT,
  directScope,
  entity,
  grantFor,
  installPortalEnvironment,
  population,
} from './portal-unit.test-support';
import type { Scope } from './protocol.server';

export const listId = 'list-1';
const { origin, source, sponsor, term, year, revision } = directScope.target;
const upload = () => store.upload as Recorded | null;
const decision = () => store.decision as Recorded | null;
const current = () => decision()?.outcome ?? 'pending';

/** The receipt that row security shows this statement's actor, if any. */
const visible = (recorded: Recorded | null, params: unknown[]) =>
  recorded && params.includes(recorded.by) && recorded.assignment === store.assignment
    ? recorded
    : null;

function receiptRows(text: string, params: unknown[]): unknown[][] {
  const found = visible(params.includes('decide') ? decision() : upload(), params);
  if (!found || !params.includes(found.key)) return [];
  if (/^select "membership_import_receipts"."list_id"/u.test(text))
    return [[listId, null, found.by, found.by]];
  const target = [origin, source, sponsor, term, year, revision];
  const file = [1, 1, '1', canonicalVersion, store.file, found.key];
  const effect = [found.outcome, found.mac, found.assignment, current()];
  return [[listId, store.digest, ...target, ...file, ...effect]];
}

function itemRows(text: string, params: unknown[]): unknown[][] {
  const arms = [/"decision" is null/u.test(text), /"decision" is not null/u.test(text)];
  if (arms.some(Boolean) && !arms[Number(decision() !== null)]) return [];
  const ms = String(at.getTime());
  const own = visible(decision(), params);
  const facts = [listId, entity, origin, source, sponsor, year, '1', 1, ms, ms];
  return [
    [...facts, decision() ? ms : null, current(), own?.outcome ?? null, own?.reason ?? null, 1],
  ];
}

function listRows(text: string, params: unknown[]): unknown[][] {
  if (/left join "membership_import_receipts"/u.test(text)) return itemRows(text, params);
  const known = [store.digest, store.file, upload()?.key].some(fact => params.includes(fact));
  if (text.startsWith('select "id"')) return upload() && known ? [[listId]] : [];
  if (text.startsWith('select "upload_key"')) return upload() && known ? [[upload()?.key]] : [];
  if (text.startsWith('select "digest"')) return [[store.digest]];
  // The parent of a decision is read only while it is pending.
  if (decision()) return [];
  const upper = [origin, source, sponsor, term, year, revision, 1, 1, '1', canonicalVersion, 1];
  return [[...upper, 'submitter', 'verifier', store.file]];
}

function answer(text: string, params: unknown[]): unknown[][] {
  // Skips the revocation subquery of the current state and the `from` of `extract`.
  const [, table] = / from "(?!membership_prior_paid)(\w+)"(?!\.)/u.exec(text) ?? [];
  if (table === 'membership_import_receipts') return receiptRows(text, params);
  if (table === 'membership_import_lists') return listRows(text, params);
  if (table === 'legal_entities') return [[entity]];
  if (table === 'membership_import_rows')
    return [[1, 'alias', 'ref', 'receipt', '2040-12-31', null, null]];
  if (table === 'membership_import_assignments') {
    if (/left join "membership_import_lists"/u.test(text)) return [];
    return /legal_entity_id"?,/u.test(text.split(' from ')[0])
      ? [[store.assignment, entity, source, sponsor]]
      : [[store.assignment]];
  }
  return [];
}

export function installStore() {
  installPortalEnvironment();
  beforeEach(() => {
    Object.assign(store, { clock: null, digest: 'd'.repeat(64), file: 'f'.repeat(64) });
    reset();
    store.db = drizzle((text, params) => Promise.resolve({ rows: answer(text, params) }));
  });
}
export function reset() {
  Object.assign(store, { assignment: 'grant-1', upload: null, decision: null });
  schedule({});
}
/** Counts transactions from now on and runs each step before the one it names. */
export function schedule(steps: Readonly<Record<number, () => void>>) {
  store.transactions = 0;
  store.steps = new Map(Object.entries(steps).map(([n, step]) => [Number(n), step]));
}
export const setClock = (now: Date) => (store.clock = now);
export const setContent = (content: { digest: string; file: string }) =>
  Object.assign(store, content);
export const replaceAssignment = () => (store.assignment = 'grant-2');
type Attempt = Omit<Recorded, 'assignment'>;
export const recordUpload = (attempt: Attempt) =>
  (store.upload = { ...attempt, assignment: store.assignment });
export const recordDecision = (attempt: Attempt) =>
  (store.decision = { ...attempt, assignment: store.assignment });
