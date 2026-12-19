import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ withTenantAuthority: vi.fn() }));

vi.mock('@interdomestik/database/tenant-authority', () => ({
  readTenantAuthority: () => ({ tenantId: 'tenant-ks' }),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: hoisted.withTenantAuthority,
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));

import { getClaimTimeline } from './getClaimTimeline';

const params = { claimId: 'claim-1', authority: {} as never, viewerRole: 'admin' as const };

describe('getClaimTimeline failure vs empty (1a w56)', () => {
  beforeEach(() => hoisted.withTenantAuthority.mockReset());

  it('marks a failed read as failed, with no entries', async () => {
    hoisted.withTenantAuthority.mockRejectedValueOnce(new Error('db down'));

    expect(await getClaimTimeline(params)).toEqual({
      claimId: 'claim-1',
      entries: [],
      readFailed: true,
    });
  });

  it('returns an unmarked empty history for a claim with no stage changes', async () => {
    hoisted.withTenantAuthority.mockResolvedValueOnce([]);

    const result = await getClaimTimeline(params);
    expect(result).toEqual({ claimId: 'claim-1', entries: [] });
    expect(result.readFailed).toBeUndefined();
  });
});
