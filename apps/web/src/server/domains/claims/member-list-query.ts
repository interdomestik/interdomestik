import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { branches, claims, user } from '@interdomestik/database/schema';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { claimLifecycleStatusSql } from '@interdomestik/domain-claims/claims/lifecycle-read-sql';
import { memberPendingInformationRequests } from '@interdomestik/domain-claims/claims/member-pending-information-request';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  deriveMemberCasePage,
  firstMemberRequests,
  MEMBER_CASE_LIMIT,
  type MemberCaseCandidate,
} from './derive-member-case-page';
import { buildClaimsQuery, type ClaimsQueryRow } from './queries';
import type { MemberCasesFilters } from './types';

export class MemberCaseSnapshotChanged extends Error {
  constructor() {
    super('Member cases changed while reading the list');
    this.name = 'MemberCaseSnapshotChanged';
  }
}

function sameRead<T>(
  before: readonly T[],
  after: readonly T[],
  id: (row: T) => string,
  equal: (first: T, second: T) => boolean
) {
  if (before.length !== after.length) return false;
  const current = new Map(after.map(row => [id(row), row]));
  return before.every(row => {
    const found = current.get(id(row));
    return found !== undefined && equal(row, found);
  });
}

type CaseFacts = Pick<
  ClaimsQueryRow['claim'],
  'id' | 'tenantId' | 'userId' | 'title' | 'createdAt' | 'updatedAt'
> &
  Pick<MemberCaseCandidate, 'status'>;

function sameCase(a: CaseFacts, b: CaseFacts) {
  return (
    a.id === b.id &&
    a.tenantId === b.tenantId &&
    a.userId === b.userId &&
    a.title === b.title &&
    a.status === b.status &&
    a.createdAt?.getTime() === b.createdAt?.getTime() &&
    a.updatedAt?.getTime() === b.updatedAt?.getTime()
  );
}

type RequestFacts = Awaited<
  NonNullable<ReturnType<typeof memberPendingInformationRequests>>
>[number];

function sameRequest(a: RequestFacts, b: RequestFacts) {
  return (
    a.claimId === b.claimId &&
    a.dueAt.getTime() === b.dueAt.getTime() &&
    a.requestedInformation === b.requestedInformation &&
    a.explanationForMember === b.explanationForMember
  );
}

export async function getMemberCasesQuery(filters: MemberCasesFilters) {
  const admission = await requireAdmittedMember();
  if (!admission.ok) throw new UnauthorizedError();
  const { authority } = admission.authorized;
  return withTenantAuthority(authority, async tx => {
    const scope = readTenantAuthority(authority);
    const { tenantId, principal } = scope;
    const pending = memberPendingInformationRequests(tx, scope);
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
    const candidateRead = tx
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
    const candidates = await candidateRead;
    const requests = await pending;
    const { page, ...summary } = deriveMemberCasePage(
      candidates,
      firstMemberRequests(requests),
      filters
    );
    const fullRows =
      page.length === 0
        ? []
        : await tx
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
    // Both repeated reads bracket page hydration, even on an empty page.
    const currentCandidates = await candidateRead;
    const currentRequests = await pending;
    if (
      !sameRead(
        candidates,
        currentCandidates,
        row => row.id,
        (a, b) => sameCase(a, b) && a.matchesSearch === b.matchesSearch
      ) ||
      !sameRead(requests, currentRequests, row => row.requestId, sameRequest)
    ) {
      throw new MemberCaseSnapshotChanged();
    }

    const fullById = new Map(fullRows.map(row => [row.claim.id, row]));
    const rows = page.map(({ candidate, request }) => {
      const full = fullById.get(candidate.id);
      if (!full || !sameCase(candidate, { ...full.claim, status: full.status })) {
        throw new MemberCaseSnapshotChanged();
      }
      return {
        claim: full.claim,
        claimant: full.claimant,
        staff: null,
        branch: null,
        assignedAt: full.claim.assignedAt,
        unreadCount: 0,
        requestedInformation: request?.requestedInformation ?? null,
      };
    });
    return { rows, ...summary };
  });
}
