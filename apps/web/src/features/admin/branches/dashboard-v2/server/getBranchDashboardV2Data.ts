import { isAllowedInAdmin } from '@/lib/rbac-portals';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { getBranchCashPendingCount } from '@/features/admin/branches/server/branch-cash-metrics';
import { computeHealthScore } from '@/features/admin/health/health-model';
import { getOpenClaimsFilter, getSlaBreachesFilter } from '@/features/admin/kpis/kpi-definitions';
import { getOldestBranchLateCase } from '@/server/domains/claims/oldest-branch-late-case';
import { delegateSuperAdminBranchOwner } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { readTenantCurrency } from '@interdomestik/database/tenant-directory';
import { branches, claims, user } from '@interdomestik/database/schema';
import * as lifecycleSql from '@interdomestik/domain-claims/claims/lifecycle-read-sql';
import { ROLES, scopeFilter } from '@interdomestik/shared-auth';
import * as Sentry from '@sentry/nextjs';
import { and, count, eq, inArray, or } from 'drizzle-orm';

import { getAgentMetrics, getStaffLoad } from './branch-dashboard-v2-metrics';
import type { BranchDashboardV2Data } from './branch-dashboard-v2-types';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { UnauthorizedError } from '@interdomestik/shared-auth/errors';

export type { BranchDashboardV2Data } from './branch-dashboard-v2-types';

/** The exact-row predicate when the branch is bound by id: a resolved owner or a manager's own. */
function lookupByIdOnly(
  resolvedOwnerBranchId: string | null,
  userRole: string | null | undefined,
  branchId: string
) {
  if (resolvedOwnerBranchId) return eq(branches.id, resolvedOwnerBranchId);
  return userRole === ROLES.branch_manager ? eq(branches.id, branchId) : null;
}

export async function getBranchDashboardV2Data(
  branchId: string
): Promise<BranchDashboardV2Data | null> {
  return Sentry.withServerActionInstrumentation(
    'getBranchDashboardV2Data',
    { recordResponse: false },
    async () => {
      let managerBranchResolved = false;
      try {
        const authorized = await authorizeSessionTenant();
        if (!authorized) throw new UnauthorizedError('Unauthorized');
        const { session, authority: sessionAuthority } = authorized;

        // RBAC Checks
        const userRole = session.user.role;

        // Allow-list: only the admin-portal roles see a branch dashboard; every other role is denied.
        if (!isAllowedInAdmin(userRole)) {
          throw new Error('Forbidden');
        }

        if (userRole === ROLES.branch_manager) {
          const assignedBranchId = session.user.branchId?.trim();
          if (!assignedBranchId || assignedBranchId !== branchId) {
            const error = new Error('Forbidden: Branch Scope');
            Sentry.captureException(error, { extra: { assignedBranchId, branchId } });
            return null;
          }
        }

        // Tenant Scoping
        const scope = scopeFilter(session);
        let authority: TenantAuthority = sessionAuthority;

        // Super_admin (cross-tenant) first resolves the branch's owning tenant from its id or
        // code; every scope then reads the branch inside one tenant context. Support lookup by
        // either ID (UUID) or code (e.g., branch_mk_b).
        let resolvedOwnerBranchId: string | null = null;
        if (scope.isCrossTenantScope) {
          const owner = await delegateSuperAdminBranchOwner(sessionAuthority, branchId);
          if (!owner) {
            return null; // Unknown or ambiguous across tenants: allow the 404 handler to take over
          }
          authority = owner.authority;
          resolvedOwnerBranchId = owner.branchId;
        } else if (readTenantAuthority(sessionAuthority).tenantId !== scope.tenantId) {
          // The session authority and the role scope must name the same tenant; fail closed.
          throw new Error('Forbidden: Tenant Scope');
        }
        const { tenantId } = readTenantAuthority(authority);
        const branchResult = await withTenantAuthority(authority, tx =>
          tx.query.branches.findFirst({
            where: and(
              eq(branches.tenantId, tenantId),
              // A resolved owner binds the exact row, and so does a branch manager's assigned id;
              // the other tenant scopes match id or code in-tenant.
              lookupByIdOnly(resolvedOwnerBranchId, userRole, branchId) ??
                or(eq(branches.id, branchId), eq(branches.code, branchId))
            ),
          })
        );

        if (!branchResult) {
          return null; // Return null if not found, allowing 404 handler to take over
        }
        const resolvedBranchId = branchResult.id;
        managerBranchResolved = userRole === ROLES.branch_manager;
        // The tenant directory is not readable under RLS; currency comes from its fixed projection.
        const tenantCurrency = (await readTenantCurrency(tenantId)) ?? 'EUR';
        const lateFilter = getSlaBreachesFilter();

        // Parallel Data Fetching
        const [
          openClaimsCount,
          cashPendingCount,
          slaBreachesCount,
          totalAgentsCount,
          totalMembersCount,
          pipelineCounts,
          agentsData,
          staffData,
          oldestLateCase,
        ] = await Promise.all([
          withTenantAuthority(authority, tx =>
            tx
              .select({ count: count() })
              .from(claims)
              .where(
                and(
                  eq(claims.branchId, resolvedBranchId),
                  eq(claims.tenantId, tenantId),
                  getOpenClaimsFilter()
                )
              )
          ),

          getBranchCashPendingCount({ authority, branchId: resolvedBranchId }),

          withTenantAuthority(authority, tx =>
            tx
              .select({ count: count() })
              .from(claims)
              .where(
                and(
                  eq(claims.branchId, resolvedBranchId),
                  eq(claims.tenantId, tenantId),
                  lateFilter
                )
              )
          ),

          withTenantAuthority(authority, tx =>
            tx
              .select({ count: count() })
              .from(user)
              .where(
                and(
                  eq(user.branchId, resolvedBranchId),
                  eq(user.tenantId, tenantId),
                  eq(user.role, 'agent')
                )
              )
          ),

          withTenantAuthority(authority, tx =>
            tx
              .select({ count: count() })
              .from(user)
              .where(
                and(
                  eq(user.branchId, resolvedBranchId),
                  eq(user.tenantId, tenantId),
                  inArray(user.role, ['user', 'member'])
                )
              )
          ),

          withTenantAuthority(authority, tx =>
            tx
              .select({ status: lifecycleSql.claimLifecycleStatusSql(), count: count() })
              .from(claims)
              .where(and(eq(claims.branchId, resolvedBranchId), eq(claims.tenantId, tenantId)))
              .groupBy(lifecycleSql.claimLifecycleStatusSql())
          ),

          getAgentMetrics(resolvedBranchId, authority),

          getStaffLoad(resolvedBranchId, authority),

          managerBranchResolved
            ? getOldestBranchLateCase(resolvedBranchId, authority, lateFilter)
            : null,
        ]);

        // Compute Branch Health
        const kpis = {
          openClaims: openClaimsCount[0]?.count ?? 0,
          cashPending: cashPendingCount,
          slaBreaches: slaBreachesCount[0]?.count ?? 0,
          isActive: branchResult.isActive,
          totalAgents: totalAgentsCount[0]?.count ?? 0,
          totalMembers: totalMembersCount[0]?.count ?? 0,
        };

        const branchHealth = computeHealthScore(kpis);

        return {
          branch: {
            id: branchResult.id,
            name: branchResult.name,
            code: branchResult.code ?? '',
            isActive: branchResult.isActive,
            currency: tenantCurrency,
          },
          health: {
            ...branchHealth,
            count: branchHealth.score,
          },
          kpis,
          pipeline: pipelineCounts.map(p => ({ status: p.status ?? 'unknown', count: p.count })),
          agentHealth: agentsData.map(a => {
            const h = computeHealthScore({
              openClaims: a.openClaims,
              cashPending: a.cashPending,
              slaBreaches: a.slaBreaches,
              isActive: true, // Agents assumed active for scoring context
            });
            return {
              id: a.id,
              name: a.name,
              health: { ...h, count: h.score },
              metrics: {
                openClaims: a.openClaims,
                cashPending: a.cashPending,
                slaBreaches: a.slaBreaches,
              },
            };
          }),
          staffLoad: staffData,
          ...(managerBranchResolved && { oldestLateCase }),
        };
      } catch (error) {
        console.error('getBranchDashboardV2Data error:', error);
        Sentry.captureException(error, { extra: { branchId } });
        // After the manager's branch has been verified, a failed read gets the route's retry UI.
        if (managerBranchResolved) throw new Error('Branch dashboard read failed');
        return null;
      }
    }
  );
}
