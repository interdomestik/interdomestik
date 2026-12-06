import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getNotificationsCore } from './get';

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
