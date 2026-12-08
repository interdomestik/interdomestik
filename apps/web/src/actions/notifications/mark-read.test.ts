import { markAsReadCore as markDomainRead } from '@interdomestik/domain-communications/notifications/mark-read';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markAsReadCore } from './mark-read.core';

const { enforceRateLimit } = vi.hoisted(() => ({ enforceRateLimit: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit }));

// Mock the domain function
vi.mock('@interdomestik/domain-communications/notifications/mark-read', () => ({
  markAsReadCore: vi.fn(async () => ({ success: true, notificationId: 'notif-123' })),
  markAllAsReadCore: vi.fn(async () => ({ success: true })),
}));

describe('actions/notifications markAsReadCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceRateLimit.mockReset().mockResolvedValue(null);
  });

  it('throws validation error for empty notificationId', async () => {
    await expect(
      markAsReadCore({
        session: { user: { id: 'u1' } } as never,
        authority: null,
        notificationId: '',
        requestHeaders: new Headers(),
      })
    ).rejects.toThrow('Notification ID is required');
  });

  it('calls domain function for valid notificationId', async () => {
    const result = await markAsReadCore({
      session: { user: { id: 'u1' } } as never,
      authority: null,
      notificationId: 'notif-123',
      requestHeaders: new Headers(),
    });
    expect(result).toEqual({ success: true, notificationId: 'notif-123' });
    expect(markDomainRead).toHaveBeenCalledTimes(1);
  });

  it('refuses a rate-limited member before acknowledging the notification', async () => {
    enforceRateLimit.mockResolvedValueOnce(new Response(null, { status: 429 }));

    await expect(
      markAsReadCore({
        session: { user: { id: 'member-1', role: 'member', tenantId: 'tenant_ks' } } as never,
        authority: null,
        notificationId: 'notif-123',
        requestHeaders: new Headers(),
      })
    ).rejects.toThrow('Too many requests');

    expect(markDomainRead).not.toHaveBeenCalled();
  });
});
