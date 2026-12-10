import { and, claims, eq, type TenantTransaction } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
  type TenantAuthorityDescriptor,
  type TenantAuthorityPrincipal,
} from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { isNull, or } from 'drizzle-orm';

import { claimLifecycleStatusNotIn } from '../claims/lifecycle-read-sql';
import { isVehicleTransitionEvidenceCategory } from '../claims/transition-evidence';
import { buildScopedStaffClaimWhere } from './scope';

type VehicleEvidenceAuthority = TenantAuthorityDescriptor & {
  principal: TenantAuthorityPrincipal;
};

export function readVehicleEvidenceAuthority(
  authority: TenantAuthority | null,
  allowOfficeLead: boolean
): VehicleEvidenceAuthority | null {
  if (!authority) return null;
  try {
    const descriptor = readTenantAuthority(authority);
    const principal = descriptor.principal;
    if (!principal || descriptor.purpose !== 'session') return null;
    if (descriptor.tenantId !== descriptor.accessTenantId) return null;
    if (principal.role === 'staff') return { ...descriptor, principal };
    if (allowOfficeLead && (principal.role === 'tenant_admin' || principal.role === 'admin')) {
      return { ...descriptor, principal };
    }
    return null;
  } catch {
    return null;
  }
}

// The staff scope (tenant, branch, submitted claim) narrowed to the assignee, or the office lead's
// tenant scope. It is one predicate over `claims`, so a read can carry it in its own statement.
export function vehicleCaseScope(
  { principal, tenantId }: VehicleEvidenceAuthority,
  claimId: string
) {
  const homeAccess = or(isNull(claims.accessTenantId), eq(claims.accessTenantId, tenantId));
  const authorityScope =
    principal.role === 'staff'
      ? and(
          buildScopedStaffClaimWhere({
            tenantId,
            claimId,
            role: principal.role,
            branchId: principal.branchId,
            userId: principal.userId,
          }),
          eq(claims.staffId, principal.userId)
        )
      : withTenant(
          tenantId,
          claims.tenantId,
          and(eq(claims.id, claimId), claimLifecycleStatusNotIn(['draft']))
        );
  return and(authorityScope, homeAccess);
}

export async function scopedVehicleCase(
  tx: TenantTransaction,
  actor: VehicleEvidenceAuthority,
  claimId: string,
  lock = false
): Promise<boolean> {
  const read = tx
    .select({ category: claims.category })
    .from(claims)
    .where(vehicleCaseScope(actor, claimId))
    .limit(1);
  const [claim] = await (lock ? read.for('no key update') : read);
  return Boolean(claim && isVehicleTransitionEvidenceCategory(claim.category));
}
