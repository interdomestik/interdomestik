import { claims } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

import { resolveClaimStatusActor } from '../claims/status-actor';
import { buildStaffCaseChangeWhere } from './scope';

/**
 * Read-only pre-check for staff case-changing actions that keep an idempotency key: is the claim
 * the actor's own case (`buildStaffCaseChangeWhere`: tenant, branch, submitted, assigned to the
 * actor, all from the authority principal)? Callers refuse before reserving or replaying a key.
 * No lock and no write: the command re-checks the same scope on its locked claim read inside the
 * write transaction, so a reassignment after this read is still refused there.
 */
export async function canStaffChangeCase(
  authority: TenantAuthority,
  claimId: string
): Promise<boolean> {
  // Staff only, from a session (or test) authority principal; anything else has no own case.
  let actor: ReturnType<typeof resolveClaimStatusActor>;
  try {
    actor = resolveClaimStatusActor(authority);
  } catch {
    return false;
  }
  if (actor?.kind !== 'staff' || !claimId.trim()) return false;
  const scope = buildStaffCaseChangeWhere({
    claimId: claimId.trim(),
    userId: actor.id,
    branchId: actor.branchId,
    tenantId: actor.tenantId,
  });
  const rows = await withTenantAuthority(authority, tx =>
    // db-access-guard: tenant-scoped -- reason: the staff case-change scope carries tenant, branch and assignee.
    tx.select({ id: claims.id }).from(claims).where(scope).limit(1)
  );
  return rows.length > 0;
}
