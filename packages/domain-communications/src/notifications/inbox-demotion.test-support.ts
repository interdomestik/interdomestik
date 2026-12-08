import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { vi } from 'vitest';

import type { Session } from '../types';

type InboxRow = Record<string, unknown>;
type InboxPredicate = (row: InboxRow) => boolean | null;

// An in-memory inbox: the drizzle operators the reader and mark-read use evaluate rows with SQL's
// three-valued logic, so the rows returned and changed follow from the real conditions, not from
// preprogrammed results.
const store = vi.hoisted(() => {
  const value = (row: Record<string, unknown>, column: unknown) => row[column as string];
  const ops = {
    eq: (column: unknown, expected: unknown) => (row: Record<string, unknown>) =>
      value(row, column) == null ? null : value(row, column) === expected,
    and:
      (...conditions: unknown[]) =>
      (row: Record<string, unknown>) => {
        const results = new Set(
          conditions
            .filter(condition => condition !== undefined)
            .map(condition => (condition as InboxPredicate)(row))
        );
        if (results.has(false)) return false;
        return results.has(null) ? null : true;
      },
    or:
      (...conditions: unknown[]) =>
      (row: Record<string, unknown>) => {
        const results = new Set(conditions.map(condition => (condition as InboxPredicate)(row)));
        if (results.has(true)) return true;
        return results.has(null) ? null : false;
      },
    not: (condition: unknown) => (row: Record<string, unknown>) => {
      const result = (condition as (r: typeof row) => boolean | null)(row);
      return result === null ? null : !result;
    },
    inArray: (column: unknown, values: unknown[]) => (row: Record<string, unknown>) =>
      value(row, column) == null ? null : values.includes(value(row, column)),
    isNotNull: (column: unknown) => (row: Record<string, unknown>) => value(row, column) != null,
    like: (column: unknown, pattern: string) => (row: Record<string, unknown>) => {
      const actual = value(row, column);
      if (actual == null) return null;
      if (typeof actual !== 'string') throw new TypeError('LIKE requires a text column');
      const source = pattern
        .replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
        .replaceAll('%', '.*');
      return new RegExp(`^${source}$`, 's').test(actual);
    },
  };
  return { ops, rows: [] as Record<string, unknown>[] };
});

vi.mock('drizzle-orm', () => ({
  ...store.ops,
  desc: (column: unknown) => ({ desc: column }),
  getTableColumns: (table: Record<string, unknown>) => ({ ...table }),
}));

vi.mock('@interdomestik/database/schema', () => ({
  notifications: {
    id: 'id',
    tenantId: 'tenantId',
    userId: 'userId',
    type: 'type',
    actionUrl: 'actionUrl',
    isRead: 'isRead',
    createdAt: 'createdAt',
  },
  notificationPreviewRestrictions: {
    tenantId: 'restriction.tenantId',
    notificationId: 'restriction.notificationId',
    restricted: 'restriction.restricted',
  },
}));

vi.mock('@interdomestik/database/tenant-security', () => ({
  withTenant: (tenantId: string, column: unknown, condition: unknown) =>
    store.ops.and(store.ops.eq(column, tenantId), condition),
}));

const tx = vi.hoisted(() => {
  function select() {
    let predicate: InboxPredicate = () => true;
    const query = {
      from: () => query,
      leftJoin: () => query,
      where: (condition: typeof predicate) => {
        predicate = condition;
        return query;
      },
      orderBy: () => query,
      limit: (limit: number) =>
        Promise.resolve(
          store.rows
            .filter(row => predicate(row) === true)
            .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
            .slice(0, limit)
            .map(row => ({ ...row, previewRestricted: null }))
        ),
    };
    return query;
  }

  function applyUpdate(values: InboxRow, condition: InboxPredicate) {
    const changed = store.rows.filter(row => condition(row) === true);
    for (const row of changed) Object.assign(row, values);
    const ids = changed.map(row => ({ id: row.id }));
    return Object.assign(Promise.resolve({ count: changed.length }), {
      returning: () => Promise.resolve(ids),
    });
  }

  const set = (values: InboxRow) => ({
    where: (condition: InboxPredicate) => applyUpdate(values, condition),
  });
  return { select, update: () => ({ set }) };
});

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, run: (t: typeof tx) => unknown) => run(tx),
}));
vi.mock('@interdomestik/database', () => ({
  withTenantContext: (_context: unknown, run: (t: typeof tx) => unknown) => run(tx),
}));

export const TENANT = 'tenant_ks';
const userRoles = new Map<string, string>();

export function setUserRole(userId: string, role: string) {
  userRoles.set(userId, role);
}

export function resetUsers() {
  userRoles.clear();
}

/**
 * One request of the same login: like the session reader, it loads the stored user on every
 * request and mints the request authority from that row (apps/web/src/lib/tenant-authority.server.ts).
 */
export function login(userId: string): { session: Session; authority: TenantAuthority } {
  const role = userRoles.get(userId);
  if (!role) throw new Error('Inbox fixture user has no role');
  const user = { id: userId, role, tenantId: TENANT };
  return {
    session: { user },
    authority: mintTestTenantAuthority(TENANT, {
      userId,
      role,
      purpose: 'session',
    }),
  };
}

export function inboxRow(
  id: string,
  userId: string,
  type: string,
  actionUrl: string | null,
  minute: number
) {
  return {
    id,
    tenantId: TENANT,
    userId,
    type,
    title: id,
    content: id,
    actionUrl,
    isRead: false,
    createdAt: new Date(Date.UTC(2026, 11, 8, 9, minute)),
  };
}

export const row = (id: string) => store.rows.find(candidate => candidate.id === id)!;
export const ids = (rows: { id: unknown }[]) => rows.map(candidate => candidate.id);

export { store };
