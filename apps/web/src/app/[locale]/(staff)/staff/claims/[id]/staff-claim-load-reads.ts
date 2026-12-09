import { getMessagesForClaimCore } from '@/actions/messages/get.core';
import { getStaffAssignmentOptions } from '@/features/staff/claims/assignment-options';
import type { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';

import { getPublicStatusHistoryCore } from './_core';

type PageSession = NonNullable<Parameters<typeof getMessagesForClaimCore>[0]['session']>;
type PageAuthority = NonNullable<Awaited<ReturnType<typeof authorizeStaffClaimPage>>>;

/** Staff-only reads; branch managers get empty, content-free defaults. */
export function loadStaffClaimReads(
  session: PageSession,
  authority: PageAuthority,
  claimId: string,
  restricted: boolean
) {
  const isStaff = session.user.role === 'staff';
  const branchId = session.user.branchId ?? null;
  return Promise.all([
    restricted ? Promise.resolve([]) : getPublicStatusHistoryCore({ claimId, authority }),
    isStaff ? getStaffAssignmentOptions({ branchId, authority }) : Promise.resolve([]),
    isStaff
      ? getMessagesForClaimCore({ session, authority, claimId })
      : Promise.resolve({ success: true as const, messages: [], canAcknowledge: false }),
  ]);
}
