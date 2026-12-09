import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  requestSelect: vi.fn(),
  withTenantContext: vi.fn(),
}));

vi.mock('@interdomestik/database', () => ({
  claims: { id: 'claims.id', tenantId: 'claims.tenant_id', userId: 'claims.user_id' },
  claimInformationRequests: {
    id: 'requests.id',
    claimId: 'requests.claim_id',
    tenantId: 'requests.tenant_id',
    status: 'requests.status',
  },
  withTenantContext: hoisted.withTenantContext,
}));

vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => args,
  eq: (left: unknown, right: unknown) => ({ left, right }),
}));

// access.ts reaches evidence-confirmation, whose notice writer loads the full schema; the
// drizzle-orm stub above cannot build it, and no access path sends a notice.
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueInformationRequestAnsweredNotification: vi.fn(),
}));

import { findOwnedMemberInformationRequest } from './access';

const authority = mintTestTenantAuthority('tenant-1', { userId: 'member-1', role: 'member' });
const requested = {
  claimId: 'claim-1',
  informationRequestId: 'request-1',
  authority,
  userId: 'member-1',
};

describe('findOwnedMemberInformationRequest denials', () => {
  beforeEach(() => vi.resetAllMocks());

  it('returns no upload request without a match for all ownership and open-state predicates', async () => {
    const limit = vi.fn().mockResolvedValue([]);
    const where = vi.fn().mockReturnValue({ limit });
    const innerJoin = vi.fn().mockReturnValue({ where });
    hoisted.requestSelect.mockReturnValue({ from: () => ({ innerJoin }) });
    hoisted.withTenantContext.mockImplementation(async (_authority, callback) =>
      callback({ select: hoisted.requestSelect })
    );

    await expect(findOwnedMemberInformationRequest(requested)).resolves.toBeNull();

    expect(hoisted.withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(innerJoin).toHaveBeenCalledWith(expect.any(Object), [
      { left: 'claims.id', right: 'requests.claim_id' },
      { left: 'claims.tenant_id', right: 'requests.tenant_id' },
    ]);
    expect(where).toHaveBeenCalledWith([
      { left: 'requests.id', right: 'request-1' },
      { left: 'requests.claim_id', right: 'claim-1' },
      { left: 'requests.tenant_id', right: 'tenant-1' },
      { left: 'requests.status', right: 'open' },
      { left: 'claims.user_id', right: 'member-1' },
    ]);
    expect(limit).toHaveBeenCalledWith(1);
  });

  it('stops before reading an upload request when its tenant transaction is refused', async () => {
    hoisted.withTenantContext.mockRejectedValueOnce(new Error('tenant context unavailable'));

    await expect(findOwnedMemberInformationRequest(requested)).rejects.toThrow(
      'tenant context unavailable'
    );
    expect(hoisted.requestSelect).not.toHaveBeenCalled();
  });
});
