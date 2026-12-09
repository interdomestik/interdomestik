import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DASHBOARD_CLAIM_URL_PREFIX,
  MEMBER_CLAIM_NOTIFICATION_TYPES,
  MEMBER_CLAIM_URL_PREFIX,
  STAFF_ONLY_NOTIFICATION_TYPES,
} from './audience';
import { markAllAsReadCore, markAsReadCore } from './mark-read';

vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: vi.fn(),
}));

vi.mock('./contact-audience', () => import('./contact-audience.test-support'));

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  returning: vi.fn(),
  withTenantAuthority: vi.fn(),
}));

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantAuthority,
}));

/** One request: the session user and the authority minted for that same user and role. */
function login(role: string, userId = 'u1', tenantId = 't1') {
  return {
    session: { user: { id: userId, role, tenantId } },
    authority: mintTestTenantAuthority(tenantId, { userId, role, purpose: 'session' }),
  };
}

vi.mock('@interdomestik/database/schema', () => ({
  notifications: {
    id: 'notifications.id',
    tenantId: 'notifications.tenantId',
    userId: 'notifications.userId',
    isRead: 'notifications.isRead',
    type: 'notifications.type',
    actionUrl: 'notifications.actionUrl',
  },
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((column, value) => ({ operator: 'eq', column, value })),
  and: vi.fn((...args) => ({ operator: 'and', args: args.filter(arg => arg !== undefined) })),
  or: vi.fn((...args) => ({ operator: 'or', args })),
  not: vi.fn(condition => ({ operator: 'not', condition })),
  inArray: vi.fn((column, values) => ({ operator: 'inArray', column, values })),
  isNotNull: vi.fn(column => ({ operator: 'isNotNull', column })),
  like: vi.fn((column, value) => ({ operator: 'like', column, value })),
}));

const hideStaffOnly = {
  operator: 'not',
  condition: {
    operator: 'or',
    args: [
      {
        operator: 'inArray',
        column: 'notifications.type',
        values: [...STAFF_ONLY_NOTIFICATION_TYPES],
      },
      {
        operator: 'and',
        args: [
          { operator: 'eq', column: 'notifications.type', value: 'sla_warning' },
          { operator: 'isNotNull', column: 'notifications.actionUrl' },
          { operator: 'like', column: 'notifications.actionUrl', value: '/staff/%' },
        ],
      },
    ],
  },
};

const hideMemberClaim = {
  operator: 'not',
  condition: {
    operator: 'or',
    args: [
      {
        operator: 'inArray',
        column: 'notifications.type',
        values: [...MEMBER_CLAIM_NOTIFICATION_TYPES],
      },
      {
        operator: 'and',
        args: [
          { operator: 'isNotNull', column: 'notifications.actionUrl' },
          {
            operator: 'or',
            args: [MEMBER_CLAIM_URL_PREFIX, DASHBOARD_CLAIM_URL_PREFIX].map(prefix => ({
              operator: 'like',
              column: 'notifications.actionUrl',
              value: `${prefix}%`,
            })),
          },
        ],
      },
    ],
  },
};

describe('notifications/markAsReadCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.update.mockReturnValue({ set: mocks.set });
    mocks.set.mockReturnValue({ where: mocks.where });
    mocks.where.mockReturnValue({ returning: mocks.returning });
    mocks.returning.mockResolvedValue([{ id: 'n1' }]);
    mocks.withTenantAuthority.mockImplementation((_authority, action) =>
      action({ update: mocks.update })
    );
  });

  it('marks notification as read scoped to user', async () => {
    const request = login('user');
    await markAsReadCore({ ...request, notificationId: 'n1' });

    expect(mocks.update).toHaveBeenCalled();
    expect(mocks.withTenantAuthority).toHaveBeenCalledWith(request.authority, expect.any(Function));
    const whereCall = mocks.where.mock.calls[0][0];

    expect(whereCall.operator).toBe('and');
    const args = whereCall.args;
    expect(args).toEqual([
      { operator: 'eq', column: 'notifications.tenantId', value: 't1' },
      { operator: 'eq', column: 'notifications.id', value: 'n1' },
      { operator: 'eq', column: 'notifications.userId', value: 'u1' },
      hideStaffOnly,
    ]);
  });

  it('refuses single and bulk acknowledgement before storage when unauthenticated', async () => {
    const { authority } = login('member');
    await expect(
      markAsReadCore({ session: null, authority, notificationId: 'n1' })
    ).rejects.toThrow('Not authenticated');
    await expect(markAllAsReadCore({ session: null, authority })).rejects.toThrow(
      'Not authenticated'
    );

    expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('refuses acknowledgement without an authority or with another user as its principal', async () => {
    const { session } = login('member');
    const colleague = login('staff', 'u2');

    for (const authority of [null, colleague.authority, mintTestTenantAuthority('t1')]) {
      await expect(markAsReadCore({ session, authority, notificationId: 'n1' })).rejects.toThrow(
        'Not authenticated'
      );
      await expect(markAllAsReadCore({ session, authority })).rejects.toThrow('Not authenticated');
    }

    expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('takes the role from the authority, not from the session', async () => {
    const session = { user: { id: 'u1', role: 'staff', tenantId: 't1' } };
    const { authority } = login('member');

    await markAllAsReadCore({ session, authority });

    expect(mocks.where.mock.calls[0][0].args).toContainEqual(hideStaffOnly);
  });

  it('reports a failed acknowledgement when no notification row was updated', async () => {
    mocks.returning.mockResolvedValue([]);

    const result = await markAsReadCore({
      ...login('user'),
      notificationId: 'missing-notification',
    });

    expect(result).toEqual({ success: false, error: 'Notification not found' });
  });

  it('confirms the bulk write without materializing an unbounded ID response', async () => {
    // Another tab may have already acknowledged the entire unread backlog.
    mocks.where.mockResolvedValueOnce({ count: 0 });
    const result = await markAllAsReadCore(login('user'));

    expect(result).toEqual({ success: true });
    expect(mocks.where).toHaveBeenCalledWith({
      operator: 'and',
      args: [
        { operator: 'eq', column: 'notifications.tenantId', value: 't1' },
        { operator: 'eq', column: 'notifications.userId', value: 'u1' },
        { operator: 'eq', column: 'notifications.isRead', value: false },
        hideStaffOnly,
      ],
    });
    expect(mocks.returning).not.toHaveBeenCalled();
  });

  it.each(['staff', 'tenant_admin', 'admin', 'super_admin', 'branch_manager'])(
    'lets a reader who holds %s now acknowledge staff-only notices',
    async role => {
      const request = login(role);
      await markAsReadCore({ ...request, notificationId: 'n1' });
      await markAllAsReadCore(request);

      expect(mocks.where).toHaveBeenNthCalledWith(1, {
        operator: 'and',
        args: [
          { operator: 'eq', column: 'notifications.tenantId', value: 't1' },
          { operator: 'eq', column: 'notifications.id', value: 'n1' },
          { operator: 'eq', column: 'notifications.userId', value: 'u1' },
        ],
      });
      expect(mocks.where).toHaveBeenNthCalledWith(2, {
        operator: 'and',
        args: [
          { operator: 'eq', column: 'notifications.tenantId', value: 't1' },
          { operator: 'eq', column: 'notifications.userId', value: 'u1' },
          { operator: 'eq', column: 'notifications.isRead', value: false },
        ],
      });
    }
  );

  it('leaves staff-only notices untouched for an account demoted to member', async () => {
    mocks.returning.mockResolvedValue([]);
    const request = login('member');

    const single = await markAsReadCore({ ...request, notificationId: 'staff-notice' });
    await markAllAsReadCore(request);

    expect(single).toEqual({ success: false, error: 'Notification not found' });
    expect(mocks.where.mock.calls[0][0].args).toContainEqual(hideStaffOnly);
    expect(mocks.where.mock.calls[1][0].args).toContainEqual(hideStaffOnly);
  });

  it('leaves member-claim notices untouched for a former member who is an agent now', async () => {
    mocks.returning.mockResolvedValue([]);
    const request = login('agent');

    const single = await markAsReadCore({ ...request, notificationId: 'claim-notice' });
    await markAllAsReadCore(request);

    expect(single).toEqual({ success: false, error: 'Notification not found' });
    expect(mocks.where.mock.calls[0][0].args).toContainEqual({
      operator: 'and',
      args: [hideStaffOnly, hideMemberClaim],
    });
    expect(mocks.where.mock.calls[1][0].args).toContainEqual({
      operator: 'and',
      args: [hideStaffOnly, hideMemberClaim],
    });
  });

  it.each(['member', 'staff', 'branch_manager'])(
    'does not hide member-claim notices from acknowledgement by a reader who holds %s',
    async role => {
      await markAllAsReadCore(login(role));

      expect(JSON.stringify(mocks.where.mock.calls[0][0])).not.toContain('claim_status_changed');
    }
  );
});
