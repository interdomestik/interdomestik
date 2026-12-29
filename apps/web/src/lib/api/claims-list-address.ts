import type { ClaimStatusFilter } from '@/server/domains/claims/types';
import { MEMBER_STATUS_OPTIONS, type MemberCaseFilter } from './member-case-filters';

const CLAIMS_PATH = '/member/claims';

function listStatus(value: string | null): ClaimStatusFilter {
  if (value === 'active' || value === 'draft' || value === 'closed') return value;
  return undefined;
}

function memberFilter(value: string | null): Exclude<MemberCaseFilter, 'all'> | undefined {
  if (value === 'your-turn' || value === 'office' || value === 'closed') return value;
  return undefined;
}

export function parseClaimsListAddress(params: Pick<URLSearchParams, 'get'>) {
  const rawStatus = params.get('status');
  const requestedPage = Number(params.get('page'));
  const statusFilter = listStatus(rawStatus);
  const memberBucket = memberFilter(rawStatus);
  const memberExactStatus =
    !memberBucket && !statusFilter
      ? Object.values(MEMBER_STATUS_OPTIONS).find(status => status === rawStatus)
      : undefined;
  return {
    status: memberBucket ?? statusFilter ?? memberExactStatus ?? 'all',
    statusFilter,
    memberBucket,
    memberExactStatus,
    search: params.get('search') || undefined,
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
  };
}

export function memberClaimsListHref(status: string, search?: string, page = 1) {
  const params = new URLSearchParams();
  if (status !== 'all') params.set('status', status);
  if (search) params.set('search', search);
  if (page > 1) params.set('page', String(page));
  return params.size ? `${CLAIMS_PATH}?${params}` : CLAIMS_PATH;
}
