import type { ListReturnPolicy } from '@/lib/list-return-context';

import type { LifecycleStage } from '../types';

// Exhaustive by type: a new lifecycle stage must be added here to travel back to the list.
const LIFECYCLE_STAGES: Readonly<Record<LifecycleStage, true>> = {
  intake: true,
  verification: true,
  processing: true,
  negotiation: true,
  legal: true,
  completed: true,
};

/**
 * Allow-list for the admin claims list view a claim was opened from: enum filters and the page
 * only. The free-text search, `view` and any other param are never carried.
 */
export const ADMIN_CLAIMS_RETURN_POLICY: ListReturnPolicy = {
  enums: {
    lifecycle: Object.keys(LIFECYCLE_STAGES),
    status: ['active', 'draft', 'closed'],
    assigned: ['unassigned', 'me'],
    diaspora: ['diaspora'],
  },
  pageParam: 'page',
};
