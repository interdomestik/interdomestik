import 'server-only';

import { listControlConditions } from '@/features/admin/claims/server/getAdminClaimsV2';
import {
  readVerificationQueuePreview,
  type VerificationQueueCount,
  type VerificationQueueRow,
} from '@/features/admin/verification/server/queries/get-requests';
import { ACTIONABLE_CLAIM_STATUSES } from '@interdomestik/domain-claims';
import {
  claimLifecycleStatusIn,
  claimLifecycleStatusSql,
} from '@interdomestik/domain-claims/claims/lifecycle-read-sql';
import { branches, claims, user } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { ROLES, type Role } from '@interdomestik/shared-auth';
import { and, asc, count, desc, eq, gte, sql } from 'drizzle-orm';

const TENANT_OVERVIEW_ROLES = new Set<Role>([ROLES.admin, ROLES.super_admin, ROLES.tenant_admin]);

export type AdminOverviewReadModel = {
  kpis: {
    totalMembers: number;
    totalAgents: number;
    totalActiveClaims: number;
    claimsUpdatedLast24h: number;
  };
  claimsByStage: Array<{
    stage: string;
    count: number;
  }>;
  claimsByBranch: Array<{
    branchId: string | null;
    branchName: string;
    count: number;
  }>;
  queueCounts: {
    unassignedClaims: number;
    paymentVerification: VerificationQueueCount;
  };
  oldestUnassignedClaim: { id: string; title: string } | null;
  verificationPreview: VerificationQueueRow[];
};

/**
 * Tenant overview aggregates for the authority's own tenant. The tenant and the role come only
 * from the authority's principal; tenant-wide admin roles read it, every other principal is refused
 * before a transaction opens.
 */
export async function getAdminOverviewData(
  authority: TenantAuthority
): Promise<AdminOverviewReadModel> {
  const { tenantId, principal } = readTenantAuthority(authority);
  if (!principal?.role || !TENANT_OVERVIEW_ROLES.has(principal.role as Role)) {
    throw new Error('Forbidden: Tenant Overview');
  }
  const { role, branchId } = principal;

  const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const lifecycleStatus = claimLifecycleStatusSql();

  const [
    membersRes,
    agentsRes,
    activeClaimsRes,
    updated24hRes,
    claimsByStageRes,
    claimsByBranchRes,
    unassignedClaimsRes,
    paymentVerification,
  ] = await withTenantAuthority(authority, async tx =>
    Promise.all([
      tx
        .select({ value: count() })
        .from(user)
        .where(and(eq(user.tenantId, tenantId), eq(user.role, 'member'))),
      tx
        .select({ value: count() })
        .from(user)
        .where(and(eq(user.tenantId, tenantId), eq(user.role, 'agent'))),
      tx
        .select({ value: count() })
        .from(claims)
        .where(
          and(eq(claims.tenantId, tenantId), claimLifecycleStatusIn(ACTIONABLE_CLAIM_STATUSES))
        ),
      tx
        .select({ value: count() })
        .from(claims)
        .where(
          and(
            eq(claims.tenantId, tenantId),
            claimLifecycleStatusIn(ACTIONABLE_CLAIM_STATUSES),
            gte(claims.updatedAt, last24h)
          )
        ),
      tx
        .select({
          stage: lifecycleStatus,
          count: count(),
        })
        .from(claims)
        .where(
          and(eq(claims.tenantId, tenantId), claimLifecycleStatusIn(ACTIONABLE_CLAIM_STATUSES))
        )
        .groupBy(lifecycleStatus)
        .orderBy(desc(count())),
      tx
        .select({
          branchId: claims.branchId,
          branchName: branches.name,
          count: count(),
        })
        .from(claims)
        .leftJoin(branches, and(eq(branches.id, claims.branchId), eq(branches.tenantId, tenantId)))
        .where(
          and(eq(claims.tenantId, tenantId), claimLifecycleStatusIn(ACTIONABLE_CLAIM_STATUSES))
        )
        .groupBy(claims.branchId, branches.name)
        .orderBy(desc(count())),
      tx
        .select({
          id: claims.id,
          title: claims.title,
          total: sql<number>`count(*) over ()`.mapWith(Number),
        })
        .from(claims)
        .where(
          and(
            eq(claims.tenantId, tenantId),
            ...listControlConditions({ status: 'active', assigned: 'unassigned' })
          )
        )
        .orderBy(asc(claims.createdAt), asc(claims.id))
        .limit(1),
      // Finish verification before Promise.all starts the other reads' lazy queries.
      Promise.resolve(
        await readVerificationQueuePreview(tx, {
          authority,
          tenantId,
          userRole: role,
          scope: { branchId },
        })
      ),
    ])
  );

  const oldest = unassignedClaimsRes[0];
  return {
    kpis: {
      totalMembers: Number(membersRes[0]?.value ?? 0),
      totalAgents: Number(agentsRes[0]?.value ?? 0),
      totalActiveClaims: Number(activeClaimsRes[0]?.value ?? 0),
      claimsUpdatedLast24h: Number(updated24hRes[0]?.value ?? 0),
    },
    claimsByStage: claimsByStageRes.map(row => ({
      stage: row.stage ?? 'unknown',
      count: Number(row.count ?? 0),
    })),
    claimsByBranch: claimsByBranchRes.map(row => ({
      branchId: row.branchId ?? null,
      branchName: row.branchName ?? 'Unassigned',
      count: Number(row.count ?? 0),
    })),
    queueCounts: {
      unassignedClaims: oldest?.total ?? 0,
      paymentVerification: paymentVerification.count,
    },
    oldestUnassignedClaim: oldest ? { id: oldest.id, title: oldest.title } : null,
    verificationPreview: paymentVerification.rows,
  };
}
