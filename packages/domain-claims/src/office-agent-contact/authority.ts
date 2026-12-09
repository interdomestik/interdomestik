import type { TenantTransaction } from '@interdomestik/database';
import { agentClients, branches, claims, user } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';

import { buildScopedStaffClaimWhere, buildStaffCaseChangeWhere } from '../staff-claims/scope';

export type ContactActor = {
  userId: string;
  tenantId: string;
  branchId: string | null;
  role: 'staff' | 'branch_manager' | 'agent';
};

export function resolveContactActor(
  authority: TenantAuthority,
  side: 'office' | 'agent'
): ContactActor | null {
  try {
    const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
    if (purpose !== 'session' || tenantId !== accessTenantId || !principal) return null;
    const { userId, role, branchId } = principal;
    if (side === 'agent' && role === 'agent') return { tenantId, userId, branchId, role };
    if (side === 'office' && branchId && (role === 'staff' || role === 'branch_manager')) {
      return { tenantId, userId, branchId, role };
    }
    return null;
  } catch {
    return null;
  }
}

function actorRoleScope(actor: ContactActor) {
  return withTenant(
    actor.tenantId,
    user.tenantId,
    and(
      eq(user.id, actor.userId),
      eq(user.role, actor.role),
      actor.branchId === null ? isNull(user.branchId) : eq(user.branchId, actor.branchId)
    )
  );
}

export async function actorStillCurrent(tx: TenantTransaction, actor: ContactActor, lock: boolean) {
  // db-access-guard: tenant-scoped -- reason: the live user must match the registered tenant principal.
  const query = tx.select({ id: user.id }).from(user).where(actorRoleScope(actor));
  const [row] = await (lock ? query.for('share') : query);
  return Boolean(row);
}

export async function readActiveOfficeBranch(
  tx: TenantTransaction,
  tenantId: string,
  branchId: string,
  lock: boolean | 'update'
) {
  // db-access-guard: tenant-scoped -- reason: only the branch of the scoped request or case is queried.
  const query = tx
    .select({ id: branches.id })
    .from(branches)
    .where(
      withTenant(
        tenantId,
        branches.tenantId,
        and(eq(branches.id, branchId), eq(branches.isActive, true))
      )
    );
  if (!lock) {
    const [branch] = await query;
    return Boolean(branch);
  }
  const [branch] = await query.for(lock === 'update' ? 'update' : 'share');
  return Boolean(branch);
}

export async function resolveOfficeCase(
  tx: TenantTransaction,
  actor: ContactActor,
  caseId: string,
  lock: 'share' | 'no key update'
) {
  if (actor.role === 'agent' || !actor.branchId) return null;
  const scope = {
    claimId: caseId,
    tenantId: actor.tenantId,
    branchId: actor.branchId,
    userId: actor.userId,
  };
  const staffScope =
    actor.role === 'staff'
      ? buildStaffCaseChangeWhere(scope)
      : buildScopedStaffClaimWhere({ ...scope, role: actor.role });
  // db-access-guard: tenant-scoped -- reason: the existing staff scope verifies tenant, active office branch and assignee when required.
  const query = tx
    .select({ memberId: claims.userId, branchId: claims.branchId })
    .from(claims)
    .where(
      and(
        staffScope,
        sql`coalesce(${claims.accessTenantId}, ${claims.tenantId}) = ${actor.tenantId}`
      )
    );
  const [claim] = await query.for(lock);
  if (!claim?.branchId || !(await actorStillCurrent(tx, actor, true))) return null;
  if (!(await readActiveOfficeBranch(tx, actor.tenantId, claim.branchId, true))) return null;
  return { memberId: claim.memberId, branchId: claim.branchId };
}

export function attributedMemberWhere(tenantId: string, memberId: string) {
  return withTenant(tenantId, agentClients.tenantId, eq(agentClients.memberId, memberId));
}

async function readPerson(tx: TenantTransaction, condition: SQL, lock: 'update' | 'share' | null) {
  // db-access-guard: tenant-scoped -- reason: each condition scopes the person to the authority tenant.
  const query = tx.select({ id: user.id }).from(user).where(condition);
  const [person] = await (lock ? query.for(lock) : query);
  return person;
}

export async function readActiveAttribution(
  tx: TenantTransaction,
  tenantId: string,
  memberId: string,
  lock: boolean
) {
  // FOR UPDATE on the member conflicts with the FK key-share lock of a new attribution.
  const member = await readPerson(
    tx,
    withTenant(tenantId, user.tenantId, and(eq(user.id, memberId), eq(user.role, 'member'))),
    lock ? 'update' : null
  );
  if (!member) return null;
  // The next statement sees rows that committed before the member lock. Lock inactive rows too:
  // a writer cannot revive another attachment between this read and the request commit.
  // db-access-guard: tenant-scoped -- reason: this query uses the verified member and authority tenant.
  const query = tx
    .select({ id: agentClients.id, agentId: agentClients.agentId, status: agentClients.status })
    .from(agentClients)
    .where(attributedMemberWhere(tenantId, memberId))
    .orderBy(asc(agentClients.id));
  const active = (await (lock ? query.for('share') : query)).filter(row => row.status === 'active');
  const [candidate] = active;
  if (active.length !== 1 || !candidate) return null;
  const agent = await readPerson(
    tx,
    withTenant(
      tenantId,
      user.tenantId,
      and(eq(user.id, candidate.agentId), eq(user.role, 'agent'))
    ),
    lock ? 'share' : null
  );
  return agent ? candidate : null;
}
