import { branches, claims, user } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { claimLifecycleStatusSql } from '@interdomestik/domain-claims/claims/lifecycle-read-sql';
import { memberPendingInformationRequests } from '@interdomestik/domain-claims/claims/member-pending-information-request';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  deriveMemberCasePage,
  firstMemberRequests,
  MEMBER_CASE_LIMIT,
} from './derive-member-case-page';
import { buildClaimsQuery, type ClaimsQueryRow } from './queries';
import type { ClaimsListV2Filters } from './types';

export function getMemberCasesQuery(authority: TenantAuthority, filters: ClaimsListV2Filters) {
  return withTenantAuthority(authority, async tx => {
    const { tenantId, principal } = readTenantAuthority(authority);
    const pending = memberPendingInformationRequests(tx, authority);
    if (!pending || tenantId !== filters.tenantId || principal?.userId !== filters.userId) {
      throw new UnauthorizedError();
    }

    const { where: ownCase } = buildClaimsQuery({
      ...filters,
      search: undefined,
      statuses: undefined,
      statusFilter: undefined,
      assignment: undefined,
    });
    const {
      where: searchedCase,
      joinUser,
      joinBranch,
    } = buildClaimsQuery({
      ...filters,
      statusFilter: undefined,
    });
    const branchInTenant = and(joinBranch, eq(branches.tenantId, claims.tenantId));
    const status = claimLifecycleStatusSql();
    const candidates = await tx
      .select({
        id: claims.id,
        tenantId: claims.tenantId,
        userId: claims.userId,
        title: claims.title,
        status,
        createdAt: claims.createdAt,
        updatedAt: claims.updatedAt,
        matchesSearch: sql<boolean>`coalesce(${searchedCase}, false)`,
      })
      .from(claims)
      .leftJoin(user, joinUser)
      .leftJoin(branches, branchInTenant)
      .where(ownCase)
      .orderBy(desc(claims.createdAt), desc(claims.updatedAt), asc(claims.id))
      .limit(MEMBER_CASE_LIMIT + 1);
    const requests = firstMemberRequests(await pending);
    const { page, ...summary } = deriveMemberCasePage(candidates, requests, filters);
    const rows: (ClaimsQueryRow & { requestedInformation: string | null })[] = [];
    if (page.length === 0) return { rows, ...summary };

    const fullRows = await tx
      .select({ claim: claims, claimant: { name: user.name, email: user.email }, status })
      .from(claims)
      .leftJoin(user, joinUser)
      .leftJoin(branches, branchInTenant)
      .where(
        and(
          searchedCase,
          inArray(
            claims.id,
            page.map(({ candidate }) => candidate.id)
          )
        )
      );
    const currentRequests = firstMemberRequests(await pending);
    const fullById = new Map(fullRows.map(row => [row.claim.id, row]));

    // A case or its next request can change between statements in this transaction.
    // Omit changed rows so the page never shows them under the earlier heading.
    for (const { candidate, request } of page) {
      const full = fullById.get(candidate.id);
      const before = requests.get(candidate.id);
      const after = currentRequests.get(candidate.id);
      if (
        !full ||
        full.claim.tenantId !== tenantId ||
        full.claim.userId !== principal.userId ||
        full.status !== candidate.status ||
        full.claim.title !== candidate.title ||
        full.claim.createdAt?.getTime() !== candidate.createdAt?.getTime() ||
        full.claim.updatedAt?.getTime() !== candidate.updatedAt?.getTime() ||
        before?.requestId !== after?.requestId ||
        before?.dueAt.getTime() !== after?.dueAt.getTime() ||
        before?.requestedInformation !== after?.requestedInformation
      ) {
        continue;
      }
      rows.push({
        claim: full.claim,
        claimant: full.claimant,
        staff: null,
        branch: null,
        assignedAt: full.claim.assignedAt,
        unreadCount: 0,
        requestedInformation: request?.requestedInformation ?? null,
      });
    }
    return { rows, ...summary };
  });
}
