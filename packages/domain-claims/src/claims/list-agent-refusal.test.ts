import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { listClaims } from './list';

const { withTenantAuthority } = vi.hoisted(() => ({ withTenantAuthority: vi.fn() }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({ withTenantAuthority }));

describe('legacy claim list admission', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['agent', 'agent', 'member'],
    ['staff', 'agent', 'staff_queue'],
    ['agent', 'staff', 'admin'],
    ['tenant_admin', 'tenant_admin', 'agent_queue'],
  ] as const)(
    'refuses role %s, authority %s and scope %s before opening a transaction',
    async (role, principalRole, scope) => {
      const session = {
        user: { id: 'actor-1', tenantId: 'tenant_ks', role, branchId: 'branch-a' },
      };
      const authority = mintTestTenantAuthority('tenant_ks', {
        userId: 'actor-1',
        role: principalRole,
        branchId: 'branch-a',
        purpose: 'session',
      });
      await expect(
        listClaims({ session, authority, scope, page: 1, perPage: 10 })
      ).resolves.toEqual({
        success: false,
        error: 'Unauthorized',
      });
      expect(withTenantAuthority).not.toHaveBeenCalled();
    }
  );
});
