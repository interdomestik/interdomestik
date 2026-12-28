import type { MemberCaseCounts } from '@/lib/api/member-case-filters';
import type { ClaimStatus } from '@interdomestik/database/constants';
import {
  CLOSED_STATUSES,
  DRAFT_STATUSES,
  IN_PROGRESS_STATUSES,
  type ClaimsListV2Filters,
} from './types';

export const MEMBER_CASE_LIMIT = 2000;

export type MemberCaseCandidate = {
  id: string;
  tenantId: string;
  userId: string;
  status: ClaimStatus | null;
  matchesSearch: boolean;
};

type PendingRequest = {
  claimId: string;
  requestId: string;
  dueAt: Date;
  requestedInformation: string;
};

/** Requests arrive in deadline order, with request ID breaking ties. */
export function firstMemberRequests(requests: readonly PendingRequest[]) {
  const first = new Map<string, PendingRequest>();
  for (const request of requests) {
    if (!first.has(request.claimId)) first.set(request.claimId, request);
  }
  return first;
}

const legacyStatuses = {
  draft: DRAFT_STATUSES,
  active: IN_PROGRESS_STATUSES,
  closed: CLOSED_STATUSES,
};

// Stable sort keeps the newest-first order inside equal deadlines and among other cases.
function orderByMemberDeadline(rows: { request: PendingRequest | undefined }[]) {
  rows.sort((a, b) => {
    if (a.request && b.request) return a.request.dueAt.getTime() - b.request.dueAt.getTime();
    if (a.request) return -1;
    return b.request ? 1 : 0;
  });
}

function memberBucket(status: ClaimStatus | null, request: PendingRequest | undefined) {
  if (status && CLOSED_STATUSES.includes(status)) return 'closed';
  if (status && DRAFT_STATUSES.includes(status)) return 'draft';
  return request ? 'your-turn' : 'office';
}

/** Candidates arrive newest first, with one extra row to signal an incomplete read. */
export function deriveMemberCasePage<T extends MemberCaseCandidate>(
  candidates: readonly T[],
  requests: ReadonlyMap<string, PendingRequest>,
  filters: ClaimsListV2Filters
) {
  const { tenantId, userId, page = 1, perPage = 10, memberBucket: bucketFilter } = filters;
  const { memberExactStatus, statusFilter } = filters;
  const offset = (page - 1) * perPage;
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(perPage) || perPage < 0) {
    throw new Error('Invalid member case page');
  }

  const statuses = memberExactStatus
    ? [memberExactStatus]
    : statusFilter && legacyStatuses[statusFilter];
  const own = candidates.filter(claim => claim.tenantId === tenantId && claim.userId === userId);
  const memberCounts: MemberCaseCounts = { all: 0, 'your-turn': 0, office: 0, closed: 0 };
  if (own.length > MEMBER_CASE_LIMIT) memberCounts.capped = true;
  let draft = 0;
  const selected: { candidate: T; request: PendingRequest | undefined }[] = [];
  for (const candidate of own.slice(0, MEMBER_CASE_LIMIT)) countAndSelectCase(candidate);

  function countAndSelectCase(candidate: T) {
    if (!candidate.matchesSearch) return;
    const request = requests.get(candidate.id);
    const bucket = memberBucket(candidate.status, request);
    memberCounts.all += 1;
    if (bucket === 'draft') draft += 1;
    else memberCounts[bucket] += 1;

    const matches = bucketFilter
      ? bucket === bucketFilter
      : !statuses || (candidate.status !== null && statuses.includes(candidate.status));
    if (matches)
      selected.push({ candidate, request: bucket === 'your-turn' ? request : undefined });
  }

  orderByMemberDeadline(selected);
  return {
    page: selected.slice(offset, offset + perPage),
    facets: {
      total: memberCounts.all,
      matching: selected.length,
      active: memberCounts.office + memberCounts['your-turn'],
      draft,
      closed: memberCounts.closed,
    },
    memberCounts,
  };
}
