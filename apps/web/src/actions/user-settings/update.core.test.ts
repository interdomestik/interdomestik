import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { updateNotificationPreferencesCore, updateResidenceCountryCore } from './update.core';

const mocks = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(),
  logAuditEvent: vi.fn(),
  revalidatePath: vi.fn(),
  updateNotificationPreferencesDomain: vi.fn(),
  updateResidenceCountryDomain: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock('@/lib/audit', () => ({
  logAuditEvent: mocks.logAuditEvent,
}));

vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: mocks.enforceRateLimit,
}));

vi.mock('@interdomestik/domain-users', () => ({
  updateNotificationPreferencesCore: mocks.updateNotificationPreferencesDomain,
  updateResidenceCountryCore: mocks.updateResidenceCountryDomain,
}));

const authority = mintTestTenantAuthority('tenant_access');

describe('updateResidenceCountryCore action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enforceRateLimit.mockResolvedValue(false);
    mocks.updateResidenceCountryDomain.mockResolvedValue({
      decision: { changeState: 'pending_terms_reacceptance', toResidenceCountry: 'AT' },
      eventId: 'event-1',
      success: true,
    });
  });

  it('preserves accessTenantId when adapting the session for the domain mutation', async () => {
    await updateResidenceCountryCore({
      residenceCountry: 'AT',
      requestHeaders: new Headers(),
      authority,
      session: {
        user: {
          accessTenantId: 'tenant_access',
          id: 'member-1',
          role: 'member',
          tenantId: 'tenant_legacy',
        },
      } as never,
    });

    expect(mocks.updateResidenceCountryDomain).toHaveBeenCalledWith(
      expect.objectContaining({
        authority,
        session: expect.objectContaining({
          user: expect.objectContaining({
            accessTenantId: 'tenant_access',
            tenantId: 'tenant_legacy',
          }),
        }),
      }),
      expect.any(Object)
    );
  });
});

describe('member settings update rate limit', () => {
  const session = { user: { id: 'member-1', role: 'member', tenantId: 'tenant_access' } } as never;
  const preferences = {
    emailClaimUpdates: true,
    emailMarketing: false,
    emailNewsletter: false,
    pushClaimUpdates: true,
    pushMessages: true,
    inAppAll: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enforceRateLimit.mockResolvedValueOnce(true);
  });

  it.each([
    {
      setting: 'notification preferences',
      update: () =>
        updateNotificationPreferencesCore({
          session,
          authority,
          requestHeaders: new Headers(),
          preferences,
        }),
    },
    {
      setting: 'residence country',
      update: () =>
        updateResidenceCountryCore({
          session,
          authority,
          requestHeaders: new Headers(),
          residenceCountry: 'AT',
        }),
    },
  ])('refuses a limited $setting update before any side effects', async ({ update }) => {
    await expect(update()).resolves.toEqual({
      success: false,
      error: 'Too many requests. Please try again later.',
    });

    expect(mocks.updateNotificationPreferencesDomain).not.toHaveBeenCalled();
    expect(mocks.updateResidenceCountryDomain).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });
});
