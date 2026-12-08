import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { vi } from 'vitest';

import type { Session } from '../types';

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
        const results = conditions
          .filter(condition => condition !== undefined)
          .map(condition => (condition as (r: typeof row) => boolean | null)(row));
        if (results.includes(false)) return false;
        return results.includes(null) ? null : true;
      },
    or:
      (...conditions: unknown[]) =>
      (row: Record<string, unknown>) => {
        const results = conditions.map(condition =>
          (condition as (r: typeof row) => boolean | null)(row)
        );
        if (results.includes(true)) return true;
        return results.includes(null) ? null : false;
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
      const source = pattern.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('%', '.*');
      return new RegExp(`^${source}$`, 's').test(String(actual));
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

const tx = vi.hoisted(() => ({
  select: () => {
    let predicate: (row: Record<string, unknown>) => boolean | null = () => true;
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
  },
  update: () => ({
    set: (values: Record<string, unknown>) => ({
      where: (condition: (row: Record<string, unknown>) => boolean | null) => {
        const changed = store.rows.filter(row => condition(row) === true);
        for (const row of changed) Object.assign(row, values);
        return Object.assign(Promise.resolve({ count: changed.length }), {
          returning: () => Promise.resolve(changed.map(row => ({ id: row.id }))),
        });
      },
    }),
  }),
}));

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, run: (t: typeof tx) => unknown) => run(tx),
}));
vi.mock('@interdomestik/database', () => ({
  withTenantContext: (_context: unknown, run: (t: typeof tx) => unknown) => run(tx),
}));

export const TENANT = 'tenant_ks';
export const users = new Map<string, { role: string; tenantId: string }>();

/**
 * One request of the same login: like the session reader, it loads the stored user on every
 * request and mints the request authority from that row (apps/web/src/lib/tenant-authority.server.ts).
 */
export function login(userId: string): { session: Session; authority: TenantAuthority } {
  const stored = users.get(userId)!;
  const user = { id: userId, role: stored.role, tenantId: stored.tenantId };
  return {
    session: { user },
    authority: mintTestTenantAuthority(stored.tenantId, {
      userId,
      role: stored.role,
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
