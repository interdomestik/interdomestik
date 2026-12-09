import type { ClaimStatus } from '@interdomestik/database/constants';
import { LIFECYCLE_ACTIVE_STATUSES } from './lifecycle-read-sql';
import { CLAIM_STATUS_LIFECYCLE_STATE_MAP } from './lifecycle-state';

/**
 * Staff collect information while a case is open: every active status, never a member's draft or a
 * closed (resolved, rejected) case. Reopening a closed case is a status transition, not a request.
 */
export const INFORMATION_REQUEST_STATUSES: readonly ClaimStatus[] = LIFECYCLE_ACTIVE_STATUSES;

export function allowsInformationRequest(caseState: string, recoveryState: string): boolean {
  return INFORMATION_REQUEST_STATUSES.some(status => {
    const states = CLAIM_STATUS_LIFECYCLE_STATE_MAP[status];
    return (
      states.caseLifecycleState === caseState && states.recoveryLifecycleState === recoveryState
    );
  });
}
