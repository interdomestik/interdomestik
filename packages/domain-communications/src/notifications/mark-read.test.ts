import { MissingTenantError } from '@interdomestik/shared-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  },
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((column, value) => ({ operator: 'eq', column, value })),
  and: vi.fn((...args) => ({ operator: 'and', args })),
}));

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
      ],
    });
    expect(mocks.returning).not.toHaveBeenCalled();
  });
});
