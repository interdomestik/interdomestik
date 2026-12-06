import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  limit: vi.fn(async () => [] as unknown[]),
  where: vi.fn(() => ({ limit: undefined as unknown })),
  from: vi.fn(() => ({ where: undefined as unknown })),
  select: vi.fn(() => ({ from: undefined as unknown })),
  withTenantContext: vi.fn(),
}));

mocks.where.mockImplementation(() => ({ limit: mocks.limit }));
mocks.from.mockImplementation(() => ({ where: mocks.where }));
mocks.select.mockImplementation(() => ({ from: mocks.from }));

vi.mock('@interdomestik/database', () => {
  const db = {
    select: mocks.select,
  };
  return {
    db,
    withTenantContext: async (context: unknown, cb: (tx: unknown) => unknown) => {
      mocks.withTenantContext(context);
      return cb(db);
    },
  };
});

vi.mock('@interdomestik/database/schema', () => ({
  userNotificationPreferences: {
    userId: 'userNotificationPreferences.userId',
    tenantId: 'userNotificationPreferences.tenantId',
  },
}));

import { getNotificationPreferencesCore } from './get';
import { DEFAULT_NOTIFICATION_PREFERENCES } from './types';

describe('getNotificationPreferencesCore', () => {
  const authority = mintTestTenantAuthority('tenant-1');
  const session = {
    user: { id: 'user-1', role: 'user', tenantId: 'tenant-1' },
  } as unknown as NonNullable<import('./context').Session>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns defaults when no preferences exist', async () => {
    const result = await getNotificationPreferencesCore({
      authority,
      session,
    });

    expect(result).toEqual({
      success: true,
      preferences: DEFAULT_NOTIFICATION_PREFERENCES,
      error: undefined,
    });
    expect(mocks.withTenantContext).toHaveBeenCalledWith(authority);
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.limit).toHaveBeenCalledWith(1);
  });

  it.each([
    { missing: 'session', session: null, authority },
    { missing: 'tenant authority', session, authority: null },
  ])('refuses an absent $missing without reading preferences', async ({ session, authority }) => {
    await expect(getNotificationPreferencesCore({ session, authority })).resolves.toEqual({
      success: false,
      error: 'Unauthorized',
    });

    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
  });
});
