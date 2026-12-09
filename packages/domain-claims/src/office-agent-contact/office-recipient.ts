import type { TenantTransaction } from '@interdomestik/database';
import { claims, user } from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, asc, eq, sql } from 'drizzle-orm';

import { claimLifecycleStatusNotIn } from '../claims/lifecycle-read-sql';
import { readActiveOfficeBranch } from './authority';
import { selectOfficeRecipient } from './contracts';

type Office = {
  tenantId: string;
  memberId: string;
  officeBranchId: string;
  requestedByUserId: string;
};

async function hasEligibleCase(tx: TenantTransaction, office: Office, assignee?: string) {
  // Select no case fields: an eligible, locked case is a witness for delivering only to the office.
  // db-access-guard: tenant-scoped -- reason: the request's tenant, member and office bound the recipient eligibility witness.
  const [witness] = await tx
    .select({ id: claims.id })
    .from(claims)
    .where(
      withTenant(
        office.tenantId,
        claims.tenantId,
        and(
          eq(claims.userId, office.memberId),
          eq(claims.branchId, office.officeBranchId),
          sql`coalesce(${claims.accessTenantId}, ${claims.tenantId}) = ${office.tenantId}`,
          claimLifecycleStatusNotIn(['draft']),
          assignee ? eq(claims.staffId, assignee) : undefined
        )
      )
    )
    .orderBy(asc(claims.id))
    .limit(1)
    .for('share');
  return Boolean(witness);
}

export async function resolveContactOfficeRecipient(tx: TenantTransaction, office: Office) {
  if (!(await readActiveOfficeBranch(tx, office.tenantId, office.officeBranchId, 'update')))
    return null;
  // Lock existing branch accounts even before filtering their roles: a concurrent promotion may
  // otherwise make a previously singular branch-manager recipient ambiguous. The branch lock
  // also serializes insertion or movement of an account via the branch FK.
  // db-access-guard: tenant-scoped -- reason: recipient candidates are restricted to the verified request tenant and active office.
  const accounts = await tx
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(withTenant(office.tenantId, user.tenantId, eq(user.branchId, office.officeBranchId)))
    .orderBy(asc(user.id))
    .for('share');
  const creator = accounts.find(row => row.id === office.requestedByUserId);
  if (creator?.role === 'staff' && (await hasEligibleCase(tx, office, creator.id)))
    return creator.id;
  const managers = accounts.filter(row => row.role === 'branch_manager').map(row => row.id);
  const preferredManager = creator?.role === 'branch_manager' ? creator.id : null;
  const manager = selectOfficeRecipient(preferredManager, managers);
  return manager && (await hasEligibleCase(tx, office)) ? manager : null;
}
