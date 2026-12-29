import { ACTIONABLE_CLAIM_STATUSES } from '@interdomestik/domain-claims';

import type { ListReturnPolicy } from '@/lib/list-return-context';

/**
 * Allow-list for the staff queue view a claim was opened from, in the param order of
 * buildStaffClaimsHref. Enum filters and the page only: the free-text search is never carried.
 * `mine` is only a staff filter, mirroring parseStaffAssignmentFilter.
 */
export function staffQueueReturnPolicy(role: string | null | undefined): ListReturnPolicy {
  return {
    enums: {
      assigned: role === 'staff' ? ['mine', 'unassigned'] : ['unassigned'],
      status: [...ACTIONABLE_CLAIM_STATUSES],
      diaspora: ['diaspora'],
      ...(role === 'staff' ? { view: ['office', 'member', 'late'] } : {}),
    },
    pageParam: 'page',
  };
}
