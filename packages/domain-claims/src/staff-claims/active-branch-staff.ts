import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

export function readActiveBranchStaff(
  authority: TenantAuthority | null,
  active: boolean
): { tenantId: string; branchId: string; userId: string } | null {
  if (active !== true || !authority) return null;
  try {
    const { purpose, tenantId, accessTenantId, principal } = readTenantAuthority(authority);
    if (
      purpose !== 'session' ||
      tenantId !== accessTenantId ||
      principal?.role !== 'staff' ||
      !principal.userId ||
      !principal.branchId?.trim()
    ) {
      return null;
    }
    return { tenantId, branchId: principal.branchId, userId: principal.userId };
  } catch {
    return null;
  }
}
