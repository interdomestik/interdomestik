import {
  ACTIONABLE_CLAIM_STATUSES,
  parseDiasporaOriginFilter,
  type DiasporaOriginFilter,
} from '@interdomestik/domain-claims';
import { clampPage } from '@/lib/pagination';

export type SearchParamValue = string | string[] | undefined;

export type StaffAssignmentFilter = 'all' | 'mine' | 'unassigned';

export function parseStaffStatusFilter(value: SearchParamValue) {
  const filter = getSingleParam(value);
  return (ACTIONABLE_CLAIM_STATUSES as readonly string[]).includes(filter ?? '')
    ? (filter as (typeof ACTIONABLE_CLAIM_STATUSES)[number])
    : undefined;
}

export function parseSearchTerm(value: SearchParamValue) {
  const normalized = getSingleParam(value)?.trim();
  return normalized || undefined;
}

export function parseDiasporaFilter(value: SearchParamValue): DiasporaOriginFilter {
  return parseDiasporaOriginFilter(getSingleParam(value));
}

export const STAFF_CLAIMS_PAGE_SIZE = 20;

// Digits only and at most four of them; anything else is page 1 (the page is then fitted to the total).
export function parseStaffClaimsPage(value: SearchParamValue): number {
  const page = getSingleParam(value);
  return page && /^\d{1,4}$/.test(page) ? clampPage(Number(page)) : 1;
}

export function getSingleParam(value: SearchParamValue) {
  return Array.isArray(value) ? value[0] : value;
}

export function parseStaffAssignmentFilter(
  value: SearchParamValue,
  role: string | null | undefined
): StaffAssignmentFilter {
  const filter = getSingleParam(value);

  if (filter === 'unassigned') {
    return 'unassigned';
  }

  if (filter === 'mine' && role === 'staff') {
    return 'mine';
  }

  return 'all';
}

type QueueAddress = {
  assigned: StaffAssignmentFilter;
  diasporaOrigin: DiasporaOriginFilter;
  page?: number;
  view?: 'all' | 'office' | 'member' | 'late';
  search?: string;
  status?: (typeof ACTIONABLE_CLAIM_STATUSES)[number];
};

export function buildStaffClaimsQuery(args: QueueAddress) {
  const params = new URLSearchParams();

  if (args.assigned !== 'all') {
    params.set('assigned', args.assigned);
  }

  if (args.status) {
    params.set('status', args.status);
  }

  if (args.diasporaOrigin !== 'all') {
    params.set('diaspora', args.diasporaOrigin);
  }

  if (args.search) {
    params.set('search', args.search);
  }

  if (args.view && args.view !== 'all') {
    params.set('view', args.view);
  }

  if (args.page && args.page > 1) {
    params.set('page', String(args.page));
  }

  return params;
}

export function buildStaffClaimsHref(args: QueueAddress) {
  const query = buildStaffClaimsQuery(args).toString();
  return query ? `/staff/claims?${query}` : '/staff/claims';
}
