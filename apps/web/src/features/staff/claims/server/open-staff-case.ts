import { recordCaseOpened, recordCaseOpenRefused } from '@/lib/case-open-record';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { getStaffClaimDetail } from '@interdomestik/domain-claims';

import { authorizeStaffClaimPage, type StaffClaimPageUser } from './authorize-staff-claim-page';

type OpenedStaffCase = {
  authority: TenantAuthority;
  detail: NonNullable<Awaited<ReturnType<typeof getStaffClaimDetail>>>;
};

async function readStaffCase(
  user: StaffClaimPageUser,
  claimId: string
): Promise<OpenedStaffCase | null> {
  if (user.role !== 'staff' && user.role !== 'branch_manager') return null;
  // Bind these readers to the authenticated user's authority, including their exact role/branch.
  const authority = await authorizeStaffClaimPage(user);
  const detail = authority && (await getStaffClaimDetail({ claimId, authority }));
  return detail ? { authority, detail } : null;
}

/** The case for the staff page. The opening, or the refusal, is recorded before it answers. */
export async function openStaffCase(
  user: StaffClaimPageUser,
  claimId: string
): Promise<OpenedStaffCase | null> {
  const opened = await readStaffCase(user, claimId);
  if (opened) {
    await recordCaseOpened(opened.authority, { claimId: opened.detail.claim.id, surface: 'staff' });
  } else {
    await recordCaseOpenRefused(claimId);
  }
  return opened;
}
