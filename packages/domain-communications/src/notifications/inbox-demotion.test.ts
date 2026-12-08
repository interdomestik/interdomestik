import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getNotificationsCore } from './get';
import { markAllAsReadCore, markAsReadCore } from './mark-read';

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

const TENANT = 'tenant_ks';
const users = new Map<string, { role: string; tenantId: string }>();

/**
 * One request of the same login: like the session reader, it loads the stored user on every
 * request and mints the request authority from that row (apps/web/src/lib/tenant-authority.server.ts).
 */
function login(userId: string) {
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

function inboxRow(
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

const row = (id: string) => store.rows.find(candidate => candidate.id === id)!;
const ids = (rows: { id: unknown }[]) => rows.map(candidate => candidate.id);

describe('inbox after a staff account is demoted', () => {
  beforeEach(() => {
    users.clear();
    users.set('staff-1', { role: 'staff', tenantId: TENANT });
    users.set('staff-2', { role: 'staff', tenantId: TENANT });
    store.rows.splice(
      0,
      store.rows.length,
      inboxRow('staff-submitted', 'staff-1', 'staff_claim_submitted', '/staff/claims/c1', 1),
      inboxRow('staff-sla', 'staff-1', 'sla_warning', '/staff/claims/c2', 2),
      inboxRow('staff-assigned', 'staff-1', 'claim_assigned', '/staff/claims/c3', 3),
      inboxRow('seasonal', 'staff-1', 'sla_warning', '/dashboard', 4),
      inboxRow('ordinary', 'staff-1', 'claim_status_changed', '/member/claims/c4', 5),
      inboxRow('no-link-sla', 'staff-1', 'sla_warning', null, 6),
      inboxRow('colleague', 'staff-2', 'staff_claim_submitted', '/staff/claims/c5', 7),
      {
        ...inboxRow('other-tenant', 'staff-1', 'claim_status_changed', '/member', 8),
        tenantId: 'x',
      }
    );
  });

  it('hides staff notices from the same login once its stored role is member', async () => {
    const asStaff = await getNotificationsCore(login('staff-1'));
    expect(ids(asStaff)).toEqual([
      'no-link-sla',
      'ordinary',
      'seasonal',
      'staff-assigned',
      'staff-sla',
      'staff-submitted',
    ]);

    users.set('staff-1', { role: 'member', tenantId: TENANT });

    const asMember = await getNotificationsCore(login('staff-1'));
    expect(ids(asMember)).toEqual(['no-link-sla', 'ordinary', 'seasonal']);

    expect(
      await markAsReadCore({ ...login('staff-1'), notificationId: 'staff-submitted' })
    ).toEqual({ success: false, error: 'Notification not found' });
    expect(await markAsReadCore({ ...login('staff-1'), notificationId: 'seasonal' })).toEqual({
      success: true,
      notificationId: 'seasonal',
    });
    expect(await markAllAsReadCore(login('staff-1'))).toEqual({ success: true });

    for (const id of ['staff-submitted', 'staff-sla', 'staff-assigned']) {
      expect(row(id).isRead).toBe(false);
    }
    for (const id of ['seasonal', 'ordinary', 'no-link-sla']) {
      expect(row(id).isRead).toBe(true);
    }
    expect(row('colleague').isRead).toBe(false);
    expect(row('other-tenant').isRead).toBe(false);

    users.set('staff-1', { role: 'staff', tenantId: TENANT });
    const promoted = await getNotificationsCore(login('staff-1'));
    expect(promoted.filter(candidate => !candidate.isRead).map(candidate => candidate.id)).toEqual([
      'staff-assigned',
      'staff-sla',
      'staff-submitted',
    ]);
  });

  it('keeps seasonal reminders visible and markable for a member', async () => {
    users.set('staff-1', { role: 'member', tenantId: TENANT });
    const rows = await getNotificationsCore(login('staff-1'));
    expect(ids(rows)).toContain('seasonal');
    expect(await markAsReadCore({ ...login('staff-1'), notificationId: 'seasonal' })).toEqual({
      success: true,
      notificationId: 'seasonal',
    });
  });
});

describe('inbox after a member account becomes an agent', () => {
  beforeEach(() => {
    users.clear();
    users.set('member-1', { role: 'member', tenantId: TENANT });
    users.set('member-2', { role: 'member', tenantId: TENANT });
    store.rows.splice(
      0,
      store.rows.length,
      inboxRow('claim-status', 'member-1', 'claim_status_changed', '/member/claims/c1', 1),
      inboxRow('claim-submitted', 'member-1', 'claim_submitted', null, 2),
      inboxRow('claim-message', 'member-1', 'new_message', '/member/claims/c2', 3),
      inboxRow('dashboard-message', 'member-1', 'new_message', '/dashboard/claims/c3', 4),
      inboxRow('seasonal', 'member-1', 'sla_warning', '/dashboard', 5),
      inboxRow('no-link-system', 'member-1', 'system', null, 6),
      inboxRow('colleague-claim', 'member-2', 'claim_status_changed', '/member/claims/c4', 7)
    );
  });

  it('hides claim notices from the same login once its stored role is agent', async () => {
    const asMember = await getNotificationsCore(login('member-1'));
    expect(ids(asMember)).toEqual([
      'no-link-system',
      'seasonal',
      'dashboard-message',
      'claim-message',
      'claim-submitted',
      'claim-status',
    ]);

    users.set('member-1', { role: 'agent', tenantId: TENANT });

    // The list also feeds the unread badge, so the count follows it.
    const asAgent = await getNotificationsCore(login('member-1'));
    expect(ids(asAgent)).toEqual(['no-link-system', 'seasonal']);
  });

  it('refuses single and bulk acknowledgement of claim notices for the agent', async () => {
    users.set('member-1', { role: 'agent', tenantId: TENANT });

    const refused = await markAsReadCore({ ...login('member-1'), notificationId: 'claim-status' });
    await markAllAsReadCore(login('member-1'));

    expect(refused).toEqual({ success: false, error: 'Notification not found' });
    for (const id of ['claim-status', 'claim-submitted', 'claim-message', 'dashboard-message']) {
      expect(row(id).isRead).toBe(false);
    }
    expect(row('seasonal').isRead).toBe(true);
    expect(row('no-link-system').isRead).toBe(true);
    expect(row('colleague-claim').isRead).toBe(false);
  });

  it('lets a member acknowledge their own claim notice', async () => {
    const result = await markAsReadCore({ ...login('member-1'), notificationId: 'claim-status' });

    expect(result).toEqual({ success: true, notificationId: 'claim-status' });
    expect(row('claim-status').isRead).toBe(true);
  });
});
