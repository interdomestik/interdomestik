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
 * only. `view` keeps the Ops Center (`ops`, the only non-default view AdminClaimsV2Page renders;
 * `list` is the default). The free-text search and any other param are never carried.
 */
export const ADMIN_CLAIMS_RETURN_POLICY: ListReturnPolicy = {
  enums: {
    view: ['ops'],
    lifecycle: Object.keys(LIFECYCLE_STAGES),
    status: ['active', 'draft', 'closed'],
    assigned: ['unassigned', 'me'],
    diaspora: ['diaspora'],
  },
  pageParam: 'page',
  // The Ops Center pages from 0 (OpsCenterPage / getOpsCenterData); the list pages from 1.
  zeroBasedPagesWhen: { param: 'view', value: 'ops' },
};
