import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DASHBOARD_CLAIM_URL_PREFIX,
  MEMBER_CLAIM_NOTIFICATION_TYPES,
  MEMBER_CLAIM_URL_PREFIX,
  STAFF_ONLY_NOTIFICATION_TYPES,
} from './audience';
import { getNotificationsCore } from './get';

vi.mock('./contact-audience', () => import('./contact-audience.test-support'));

const { withTenantAuthority } = vi.hoisted(() => ({ withTenantAuthority: vi.fn() }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({ withTenantAuthority }));

const member = { id: 'member-1', role: 'member', tenantId: 'tenant_ks' };

describe('notification reader tenant authority', () => {
  beforeEach(() => {
    withTenantAuthority.mockReset().mockResolvedValue([]);
  });

  it('refuses an authenticated member without authority before opening a transaction', async () => {
    await expect(
      getNotificationsCore({ session: { user: member }, authority: null })
    ).rejects.toThrow('Not authenticated');

    expect(withTenantAuthority).not.toHaveBeenCalled();
  });

  it('opens the notification read with the authenticated member authority', async () => {
    const authority = mintTestTenantAuthority(member.tenantId, {
      userId: member.id,
      role: member.role,
    });

    await expect(getNotificationsCore({ session: { user: member }, authority })).resolves.toEqual(
      []
    );

    expect(withTenantAuthority).toHaveBeenCalledExactlyOnceWith(authority, expect.any(Function));
  });
});

describe('notification reader staff-only audience', () => {
  const staff = { id: 'staff-1', role: 'staff', tenantId: 'tenant_ks' };
  const dialect = new PgDialect();
  const where = vi.fn<(condition: SQL) => void>();

  beforeEach(() => {
    where.mockReset();
    const chain = {
      select: () => chain,
      from: () => chain,
      leftJoin: () => chain,
      where: (condition: SQL) => {
        where(condition);
        return chain;
      },
      orderBy: () => chain,
      limit: () => Promise.resolve([]),
    };
    withTenantAuthority.mockReset().mockImplementation((_authority, read) => read(chain));
  });

  async function readAs(user: { id: string; role: string; tenantId: string }, role: string) {
    const authority = mintTestTenantAuthority(user.tenantId, { userId: user.id, role });
    await getNotificationsCore({ session: { user: { ...user, role } }, authority });
    expect(where).toHaveBeenCalledOnce();
    return dialect.sqlToQuery(where.mock.calls[0][0]);
  }

  it.each(['staff', 'tenant_admin', 'admin', 'super_admin', 'branch_manager'])(
    'returns staff-only notices to a reader who holds %s now',
    async role => {
      const query = await readAs(staff, role);
      expect(query.sql).not.toContain('not (');
      expect(query.params).toEqual(['tenant_ks', staff.id]);
    }
  );

  const hiddenParams = [...STAFF_ONLY_NOTIFICATION_TYPES, 'sla_warning', '/staff/%'];

  it.each(['member', 'user', 'promoter'])(
    'hides staff-only notices from the same account once its role is %s',
    async role => {
      const query = await readAs(staff, role);
      // One placeholder per staff-only type, then the sla_warning type and the staff link prefix.
      const types = STAFF_ONLY_NOTIFICATION_TYPES.map((_, index) => `$${index + 3}`).join(', ');
      const sla = STAFF_ONLY_NOTIFICATION_TYPES.length + 3;
      expect(query.sql).toContain(
        `not ("notifications"."type" in (${types}) or ("notifications"."type" = $${sla} and ` +
          `"notifications"."action_url" is not null and "notifications"."action_url" like $${sla + 1}))`
      );
      expect(query.params).toEqual(['tenant_ks', staff.id, ...hiddenParams]);
    }
  );

  it('reads the role from the authority, not the session or the stored row', async () => {
    const authority = mintTestTenantAuthority(staff.tenantId, { userId: staff.id, role: 'member' });
    await getNotificationsCore({ session: { user: staff }, authority });
    const query = dialect.sqlToQuery(where.mock.calls[0][0]);
    expect(query.params).toEqual(['tenant_ks', staff.id, ...hiddenParams]);
  });

  it('refuses an authority whose principal is another user of the same tenant', async () => {
    const authority = mintTestTenantAuthority(staff.tenantId, { userId: 'staff-2', role: 'staff' });
    await expect(getNotificationsCore({ session: { user: member }, authority })).rejects.toThrow(
      'Not authenticated'
    );
    expect(withTenantAuthority).not.toHaveBeenCalled();
  });

  it('refuses an authority without a principal', async () => {
    const authority = mintTestTenantAuthority(staff.tenantId);
    await expect(getNotificationsCore({ session: { user: staff }, authority })).rejects.toThrow(
      'Not authenticated'
    );
    expect(withTenantAuthority).not.toHaveBeenCalled();
  });

  it('keeps member notices and tenant scoping for a member reader', async () => {
    const query = await readAs(member, 'member');
    expect(query.sql).toMatch(/^\("notifications"\."tenant_id" = \$1 and \(/);
    expect(query.sql).toContain('"notifications"."user_id" = $2');
    expect(query.params.slice(0, 2)).toEqual([member.tenantId, member.id]);
    for (const type of [
      'claim_submitted',
      'new_message',
      'triage_complete',
      'document_requested',
    ]) {
      expect(query.params).not.toContain(type);
    }
  });

  const claimParams = [
    ...MEMBER_CLAIM_NOTIFICATION_TYPES,
    `${MEMBER_CLAIM_URL_PREFIX}%`,
    `${DASHBOARD_CLAIM_URL_PREFIX}%`,
  ];

  it('hides staff-only and member-claim notices from an account whose current role is agent', async () => {
    const query = await readAs(member, 'agent');
    expect(query.sql).toContain('not ("notifications"."type" in ($3, $4, $5, $6) or');
    expect(query.sql).toContain(
      'not ("notifications"."type" in ($9, $10, $11, $12, $13, $14, $15, $16) or ' +
        '("notifications"."action_url" is not null and ("notifications"."action_url" like $17 or ' +
        '"notifications"."action_url" like $18)))'
    );
    expect(query.params).toEqual(['tenant_ks', member.id, ...hiddenParams, ...claimParams]);
  });

  it('keeps link-less rows in the agent inbox by guarding the link rule with a not-null check', async () => {
    const query = await readAs(member, 'agent');
    expect(query.sql).toContain('"notifications"."action_url" is not null and');
  });

  it.each(['member', 'staff', 'tenant_admin', 'admin', 'super_admin', 'branch_manager'])(
    'leaves member-claim notices visible to a reader who holds %s now',
    async role => {
      const query = await readAs(member, role);
      for (const param of claimParams) expect(query.params).not.toContain(param);
    }
  );
});
