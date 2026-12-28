import type { MemberCaseCounts, MemberNextRequest } from '@/lib/api/member-case-filters';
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

type PendingRequest = MemberNextRequest<Date>;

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

function compareMemberRequests(a: PendingRequest, b: PendingRequest) {
  return (
    a.dueAt.getTime() - b.dueAt.getTime() ||
    Number(a.requestId > b.requestId) - Number(a.requestId < b.requestId)
  );
}

function earlierRequest(current: PendingRequest | null, candidate: PendingRequest | undefined) {
  if (!candidate || (current && compareMemberRequests(current, candidate) <= 0)) return current;
  const { claimId, requestId, dueAt, requestedInformation } = candidate;
  return { claimId, requestId, dueAt, requestedInformation };
}

// Stable sort keeps the newest-first order among cases that are not waiting.
function orderByMemberDeadline(rows: { request: PendingRequest | undefined }[]) {
  rows.sort((a, b) => {
    if (a.request && b.request) return compareMemberRequests(a.request, b.request);
    if (a.request) return -1;
    return b.request ? 1 : 0;
  });
}

function memberBucket(status: ClaimStatus | null, request: PendingRequest | undefined) {
  if (status && CLOSED_STATUSES.includes(status)) return 'closed';
  if (status && DRAFT_STATUSES.includes(status)) return 'draft';
  return request ? 'your-turn' : 'office';
}

function collectMemberCases<T extends MemberCaseCandidate>(
  candidates: readonly T[],
  requests: ReadonlyMap<string, PendingRequest>,
  bucketFilter: ClaimsListV2Filters['memberBucket'],
  statuses: readonly ClaimStatus[] | undefined
) {
  const memberCounts: MemberCaseCounts = { all: 0, 'your-turn': 0, office: 0, closed: 0 };
  let draft = 0;
  let nextRequest: PendingRequest | null = null;
  const selected: { candidate: T; request: PendingRequest | undefined }[] = [];
  for (const candidate of candidates) {
    const request = requests.get(candidate.id);
    const bucket = memberBucket(candidate.status, request);
    const waiting = bucket === 'your-turn' ? request : undefined;
    nextRequest = earlierRequest(nextRequest, waiting);
    if (!candidate.matchesSearch) continue;
    memberCounts.all += 1;
    if (bucket === 'draft') draft += 1;
    else memberCounts[bucket] += 1;

    const matches = bucketFilter
      ? bucket === bucketFilter
      : !statuses || (candidate.status !== null && statuses.includes(candidate.status));
    if (matches) selected.push({ candidate, request: waiting });
  }

  return { selected, memberCounts, nextRequest, draft };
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
  const { selected, memberCounts, nextRequest, draft } = collectMemberCases(
    own.slice(0, MEMBER_CASE_LIMIT),
    requests,
    bucketFilter,
    statuses
  );
  if (own.length > MEMBER_CASE_LIMIT) memberCounts.capped = true;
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
    nextRequest,
  };
}
