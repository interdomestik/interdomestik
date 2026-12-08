import { MissingTenantError } from '@interdomestik/shared-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STAFF_ONLY_NOTIFICATION_TYPES } from './audience';
import { markAllAsReadCore, markAsReadCore } from './mark-read';

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  returning: vi.fn(),
  withTenantContext: vi.fn(),
}));

vi.mock('@interdomestik/database', () => ({
  withTenantContext: mocks.withTenantContext,
}));

vi.mock('@interdomestik/database/schema', () => ({
  notifications: {
    id: 'notifications.id',
    tenantId: 'notifications.tenantId',
    userId: 'notifications.userId',
    isRead: 'notifications.isRead',
    type: 'notifications.type',
  },
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((column, value) => ({ operator: 'eq', column, value })),
  and: vi.fn((...args) => ({ operator: 'and', args: args.filter(arg => arg !== undefined) })),
  notInArray: vi.fn((column, values) => ({ operator: 'notInArray', column, values })),
}));

const hideStaffOnly = {
  operator: 'notInArray',
  column: 'notifications.type',
  values: [...STAFF_ONLY_NOTIFICATION_TYPES],
};

describe('notifications/markAsReadCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.update.mockReturnValue({ set: mocks.set });
    mocks.set.mockReturnValue({ where: mocks.where });
    mocks.where.mockReturnValue({ returning: mocks.returning });
    mocks.returning.mockResolvedValue([{ id: 'n1' }]);
    mocks.withTenantContext.mockImplementation((_context, action) =>
      action({ update: mocks.update })
    );
  });

  it('marks notification as read scoped to user', async () => {
    await markAsReadCore({
      session: {
        user: { id: 'u1', role: 'user', tenantId: 't1' },
      } as any,
      notificationId: 'n1',
    });

    expect(mocks.update).toHaveBeenCalled();
    expect(mocks.withTenantContext).toHaveBeenCalledWith(
      { tenantId: 't1', role: 'user' },
      expect.any(Function)
    );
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
    await expect(markAsReadCore({ session: null, notificationId: 'n1' })).rejects.toThrow(
      'Not authenticated'
    );
    await expect(markAllAsReadCore({ session: null })).rejects.toThrow('Not authenticated');

    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('refuses single and bulk acknowledgement when the member has no tenant', async () => {
    const session = { user: { id: 'u1', role: 'member', tenantId: null } };

    await expect(markAsReadCore({ session, notificationId: 'n1' })).rejects.toThrow(
      MissingTenantError
    );
    await expect(markAllAsReadCore({ session })).rejects.toThrow(MissingTenantError);

    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('reports a failed acknowledgement when no notification row was updated', async () => {
    mocks.returning.mockResolvedValue([]);

    const result = await markAsReadCore({
      session: {
        user: { id: 'u1', role: 'user', tenantId: 't1' },
      } as any,
      notificationId: 'missing-notification',
    });

    expect(result).toEqual({ success: false, error: 'Notification not found' });
  });

  it('confirms the bulk write without materializing an unbounded ID response', async () => {
    // Another tab may have already acknowledged the entire unread backlog.
    mocks.where.mockResolvedValueOnce({ count: 0 });
    const result = await markAllAsReadCore({
      session: {
        user: { id: 'u1', role: 'user', tenantId: 't1' },
      } as any,
    });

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
      const session = { user: { id: 'u1', role, tenantId: 't1' } } as any;
      await markAsReadCore({ session, notificationId: 'n1' });
      await markAllAsReadCore({ session });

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
    const session = { user: { id: 'u1', role: 'member', tenantId: 't1' } } as any;

    const single = await markAsReadCore({ session, notificationId: 'staff-notice' });
    await markAllAsReadCore({ session });

    expect(single).toEqual({ success: false, error: 'Notification not found' });
    expect(mocks.where.mock.calls[0][0].args).toContainEqual(hideStaffOnly);
    expect(mocks.where.mock.calls[1][0].args).toContainEqual(hideStaffOnly);
  });
});
