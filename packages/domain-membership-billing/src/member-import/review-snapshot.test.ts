// @vitest-environment node
import { drizzle } from 'drizzle-orm/pg-proxy';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  at,
  authorityOf,
  context,
  directScope,
  entity,
  fixture,
  installPortalEnvironment,
  scope,
} from './portal-unit.test-support';
import { issueDecisionIntent } from './proof.server';
import type { Scope } from './protocol.server';
import { readReviewLists } from './review-lists.server';
import { openImportReviewPortal } from './review.server';

// The real queries over a database that keeps Read Committed's rule: each statement sees one
// snapshot, and the peer's decision commits between two of them. The PostgreSQL lane proves the SQL.
const store = vi.hoisted(() => ({
  db: null as unknown,
  statements: [] as string[],
  decided: false,
  /** Commits the peer's decision after the first statement that matches. */
  commitsAfter: /never/u,
}));
vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: (_authority: unknown, work: (tx: unknown) => Promise<unknown>) =>
    work(store.db),
}));
vi.mock('./access.server', async original => ({
  ...(await original<typeof import('./access.server')>()),
  principal: () => Promise.resolve({ at, instant: at.toISOString() }),
  lockOperation: () => Promise.resolve(),
}));

const listId = 'list-1';
const digest = 'd'.repeat(64);
const { target } = directScope;
/** The list as `selectItems` reads it: pending, or rejected by the peer. */
const itemRow = () => {
  const ms = String(at.getTime());
  const identity = [listId, entity, target.origin, target.source, target.sponsor, target.year];
  const state = store.decided ? [ms, 'rejected'] : [null, 'pending'];
  return [...identity, '1', 1, ms, ms, ...state, null, null, false, 1];
};
function answer(text: string): unknown[][] {
  if (/from "membership_import_assignments"/u.test(text))
    return [['grant-1', entity, target.source, target.sponsor]];
  if (/from "membership_import_receipts"/u.test(text)) return [];
  // The queue and history arms name their state; a direct selector takes the list in any state.
  const arms = [/"decision" is null/u.test(text), /"decision" is not null/u.test(text)];
  const visible = arms[Number(store.decided)] || !arms.some(Boolean);
  if (!visible) return [];
  return /left join "membership_import_receipts"/u.test(text) ? [itemRow()] : [[digest]];
}

installPortalEnvironment();
beforeEach(() => {
  store.statements = [];
  store.decided = false;
  store.db = drizzle(async text => {
    store.statements.push(text);
    const rows = answer(text);
    if (store.commitsAfter.test(text)) store.decided = true;
    return { rows };
  });
});
const reviewer = (): Scope => ({ ...scope(), actor: 'delegate', role: 'tenant_admin' });

describe('a peer decision between two statements', () => {
  it.each([
    ['the queue', /"decision" is null/u],
    ['the delegations', /from "membership_import_assignments"/u],
  ])('never shows one list as pending and as decided: after %s', async (_name, commitsAfter) => {
    store.commitsAfter = commitsAfter;
    const answered = await readReviewLists(reviewer(), fixture, { pendingPage: 1, historyPage: 1 });
    expect(store.decided).toBe(true);
    const states = [...answered.pending, ...answered.history].map(item => item.current);
    expect(states).toHaveLength(1);
    expect(answered.pending.every(item => item.current === 'pending')).toBe(true);
    expect(answered.history.every(item => item.current === 'rejected')).toBe(true);
  });

  it('answers a renewal with the terminal state, not with a conflict', async () => {
    // The list is pending when it is selected and decided before its evidence is read.
    store.commitsAfter = /left join "membership_import_receipts"/u;
    const key = randomUUID();
    const bound = { listId, choice: 'approved', reason: null, key } as const;
    const shown = {
      listId,
      digest,
      assignmentId: 'grant-1',
      submitter: 'submitter',
      verifier: 'verifier',
      approval: 'ready',
      capacity: null,
      rows: [],
    } as const;
    const intent = issueDecisionIntent(reviewer(), 'session-a', bound, shown);
    const portal = openImportReviewPortal(
      context('session-a', authorityOf('delegate', 'tenant_admin'))
    )!;
    const answered = await portal.review({
      mode: 'renew',
      entity,
      listId,
      choice: 'approved',
      key,
      intent,
    });
    expect(store.decided).toBe(true);
    expect(answered).toMatchObject({
      ok: true,
      value: { status: 'decided', item: { listId, current: 'rejected', own: null } },
    });
    expect(answered).not.toHaveProperty('value.hidden');
  });
});
