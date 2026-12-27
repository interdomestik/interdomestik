import 'server-only';

import { claims } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withAccessTenant } from '@interdomestik/database/tenant-security';
import { and, asc, eq, isNull, or, type SQL } from 'drizzle-orm';

export async function getOldestBranchLateCase(
  branchId: string,
  authority: TenantAuthority,
  lateFilter: SQL | undefined
) {
  const { accessTenantId, principal, tenantId } = readTenantAuthority(authority);
  if (accessTenantId !== tenantId || principal?.branchId !== branchId) return null;

  const [oldest] = await withTenantAuthority(authority, tx =>
    tx
      .select({ id: claims.id, title: claims.title })
      .from(claims)
      .where(
        and(
          eq(claims.tenantId, tenantId),
          eq(claims.branchId, branchId),
          // The case-detail link uses the access tenant, with the owner as fallback for legacy rows.
          or(withAccessTenant({ accessTenantId }, claims), isNull(claims.accessTenantId)),
          lateFilter
        )
      )
      .orderBy(asc(claims.createdAt), asc(claims.id))
      .limit(1)
  );
  return oldest ?? null;
}
