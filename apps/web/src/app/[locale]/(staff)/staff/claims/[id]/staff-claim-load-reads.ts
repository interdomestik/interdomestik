import { readOfficeContactPage } from '@/features/office-agent-contact/read.server';
import { readNoFeeEvidenceForAssignedStaff } from '@interdomestik/domain-claims';
import type { openStaffCase } from '@/lib/open-staff-case';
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

/** Reads that depend on the viewer's role and assignment, kept out of the page's main flow. */
export async function loadRoleScopedReads(
  user: { id: string; role?: string | null },
  authority: Parameters<typeof openStaffCase>[0],
  claimId: string,
  claimStaffId: string | null | undefined
) {
  const isStaff = user.role === 'staff';
  const isAssignedStaff = isStaff && claimStaffId === user.id;
  const contactRequests =
    isAssignedStaff || user.role === 'branch_manager'
      ? await readOfficeContactPage(authority, claimId)
      : undefined;
  // Reason code and date only, for the assigned staff member; nobody else gets a no-fee read.
  const noFeeEvidence = isAssignedStaff
    ? await readNoFeeEvidenceForAssignedStaff(authority, claimId)
    : null;
  return { isStaff, isAssignedStaff, contactRequests, noFeeEvidence };
}
