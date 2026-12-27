import { recordCaseOpened, recordCaseOpenRefused } from '@/lib/case-open-record';
import { authorizeSessionUserTenant } from '@/lib/tenant-authority.server';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { getStaffClaimDetail } from '@interdomestik/domain-claims';
import { notFound } from 'next/navigation';

/** The case for the staff page. The opening, or the refusal, is recorded before it answers. */
export async function openStaffCase(authority: TenantAuthority, claimId: string) {
  const detail = await getStaffClaimDetail({ claimId, authority });
  if (detail) {
    await recordCaseOpened(authority, { claimId: detail.claim.id, surface: 'staff' });
  } else {
    await recordCaseOpenRefused(authority, claimId);
  }
  return detail;
}

/** "Not found" for a person who may not read staff cases at all, after the attempt is recorded. */
export async function refuseStaffCase(userId: string, claimId: string): Promise<never> {
  const authority = await authorizeSessionUserTenant(userId);
  if (authority) await recordCaseOpenRefused(authority, claimId);
  return notFound();
}
