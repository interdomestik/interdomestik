import { ACTIONABLE_CLAIM_STATUSES, type DiasporaOriginFilter } from '@interdomestik/domain-claims';
import { clampPage } from '@/lib/pagination';
import type { SearchParamValue, StaffAssignmentFilter } from './_core.entry';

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

export function buildStaffClaimsHref(args: {
  assigned: StaffAssignmentFilter;
  diasporaOrigin: DiasporaOriginFilter;
  page?: number;
  search?: string;
  status?: (typeof ACTIONABLE_CLAIM_STATUSES)[number];
}) {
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

  if (args.page && args.page > 1) {
    params.set('page', String(args.page));
  }

  const query = params.toString();
  return query ? `/staff/claims?${query}` : '/staff/claims';
}
