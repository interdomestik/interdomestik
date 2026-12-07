import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { ids } from './data.test-support';

export const session = (
  userId: string = ids.jurist,
  options: Parameters<typeof mintTestTenantAuthority>[1] = {}
): TenantAuthority =>
  mintTestTenantAuthority(ids.tenant, {
    purpose: 'session',
    userId,
    role: 'legal',
    branchId: ids.branch,
    ...options,
  });
export const notFound = { ok: false, code: 'not_found' } as const;
export const forbidden = { ok: false, code: 'forbidden' } as const;
